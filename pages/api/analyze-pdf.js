import { callModel } from '../../lib/llm/callModel.js';
import { extractParsed } from '../../lib/llm/structured/extractParsed.js';
import { loadRubricPrompt, buildRetryPrompt } from '../../lib/llm/loadRubricPrompt.js';
import { resolveRouteAuth } from '../../lib/llm/resolveRouteAuth.js';
import { ArxivDownloadThrottle } from '../../lib/analyzer/rateLimit.js';
import { parseRetryAfterHeader as parseRetryAfterMs } from '../../lib/llm/retryAfter.js';
import { sendProviderErrorResponse } from '../../lib/llm/ProviderError.js';
import { sendRefusalErrorResponse } from '../../lib/llm/RefusalError.js';
import { createUsageAccumulator } from '../../lib/llm/usageAccumulator.js';
import { checkAccessPassword } from '../../lib/auth/checkAccessPassword.js';
import { isPlausibleApiKey } from '../../lib/auth/apiKeyShape.js';
import { MODEL_REGISTRY } from '../../utils/models.js';
import { cropFigure, figureNumber } from '../../lib/figures/cropFigure.js';
import { figureStem, saveFigure } from '../../lib/figures/store.js';
import { createPdfCache } from '../../lib/arxiv/pdfCache.js';
import { pdfText } from '../../lib/arxiv/pdfText.js';
import path from 'path';
import fs from 'fs';

// Module-level throttle for arXiv PDF downloads. Serializes fetches across
// all concurrent /api/analyze-pdf requests served by this Node process so a
// client-side parallel fan-out (introduced with `pdfAnalysisConcurrency`)
// doesn't outpace arXiv. Spacing defaults to 15 s — arxiv.org/robots.txt's
// `Crawl-delay: 15` for /pdf (ARXIV_DOWNLOAD_DELAY_MS in rateLimit.js).
//
// Single-process assumption: Aparture is a local dev-server (npm run dev),
// so module state is shared across all requests. If this ever moves to a
// serverless/edge deployment, replace with a shared-store implementation.
const downloadThrottle = new ArxivDownloadThrottle();
const loadPdf = createPdfCache();

// Largest PDF sent to a model as a file. Anthropic accepts 32 MB per request
// and base64 adds a third, which leaves room for the prompt. The same bound
// serves every provider.
const MAX_PDF_BYTES = 23_000_000;
// About 100,000 tokens, which fits every supported model beside the prompt.
const MAX_PDF_TEXT_CHARS = 400_000;
// Less than a page of text is a scan, whose text layer holds arXiv's stamp alone.
const MIN_PDF_TEXT_CHARS = 2_000;

// Chromium allows one browser per profile directory, so fallbacks take turns.
let playwrightQueue = Promise.resolve();
function queuePlaywright(task) {
  const result = playwrightQueue.then(task);
  playwrightQueue = result.catch(() => {});
  return result;
}

// Playwright is an optional dependency. It's only needed when arXiv serves a
// reCAPTCHA page instead of the PDF bytes. If it's not installed, we return a
// dedicated error code so the pipeline can skip the paper gracefully rather
// than failing the whole run.
async function tryImportPlaywright() {
  try {
    const mod = await import('playwright');
    return mod;
  } catch {
    return null;
  }
}

// Sentinel error thrown inside the download path when reCAPTCHA is detected
// but Playwright isn't available. Caught by the handler's top-level try/catch
// so we can return a structured 422 response instead of a generic 500.
const PLAYWRIGHT_UNAVAILABLE_ERR = 'PLAYWRIGHT_UNAVAILABLE_RECAPTCHA';

// Helper function to detect if response is HTML (reCAPTCHA) instead of PDF
function isPDFResponse(buffer) {
  if (buffer.byteLength < 5) return false;

  // Check for PDF magic bytes: %PDF-
  const header = Buffer.from(buffer.slice(0, 5)).toString('ascii');
  return header === '%PDF-';
}

// The versionless or versioned arXiv ID in a PDF URL, old-style IDs
// (hep-th/9901001) included. Null when the path holds none.
function arxivIdFromPdfUrl(pdfUrl) {
  const id = new URL(pdfUrl).pathname.replace(/^\/pdf\//, '').replace(/\.pdf$/, '');
  return figureStem(id) ? id : null;
}

// Helper function to download PDF using Playwright (bypasses reCAPTCHA)
//
// The headless browser keeps its own persistent profile (temp/playwright-profile)
// and establishes its own arXiv session by visiting the abstract page first, so
// no cookies are shared with the user's browser.
async function downloadPDFWithPlaywright(chromium, pdfUrl) {
  const arxivId = arxivIdFromPdfUrl(pdfUrl);
  if (!arxivId) throw new Error(`Could not extract arXiv ID from URL: ${pdfUrl}`);
  // The abstract page and the PDF each take a slot of the arXiv spacing.
  await downloadThrottle.acquire();
  console.log('Attempting PDF download via Playwright (reCAPTCHA bypass)...');

  // A dedicated profile, so the cached arXiv session survives between runs.
  const userDataDir = path.join(process.cwd(), 'temp', 'playwright-profile');

  // Ensure temp directory exists
  if (!fs.existsSync(userDataDir)) {
    fs.mkdirSync(userDataDir, { recursive: true });
  }

  let context;
  try {
    // Launch headless persistent context for PDF download
    context = await chromium.launchPersistentContext(userDataDir, {
      headless: true,
      acceptDownloads: true,
    });

    const page = context.pages()[0] || (await context.newPage());

    // Navigate to abstract page first
    const absUrl = `https://arxiv.org/abs/${arxivId}`;
    console.log(`Navigating to abstract page: ${absUrl}`);
    await page.goto(absUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

    // Get the PDF URL and fetch it with browser context (includes cookies/session)
    const fullPdfUrl = `https://export.arxiv.org/pdf/${arxivId}.pdf`;
    console.log(`Fetching PDF via browser context: ${fullPdfUrl}`);

    await downloadThrottle.acquire();
    const response = await context.request.get(fullPdfUrl);

    if (response.status() !== 200) {
      throw new Error(`Playwright PDF download failed: HTTP ${response.status()}`);
    }

    const pdfBuffer = await response.body();
    console.log(`PDF downloaded via Playwright: ${pdfBuffer.length} bytes`);

    // Verify it's a valid PDF
    if (!isPDFResponse(pdfBuffer)) {
      throw new Error('Playwright downloaded invalid PDF (HTML/reCAPTCHA page)');
    }

    return pdfBuffer;
  } finally {
    if (context) {
      await context.close();
    }
  }
}

function downloadError(message, { status, retryAfterMs } = {}) {
  return Object.assign(new Error(message), {
    isPdfDownloadError: true,
    upstreamStatus: status,
    retryAfterMs,
  });
}

// One request in its slot of the arXiv spacing. `bytes` is null for an HTTP
// error. For a 429 or 503, `retryAfterMs` says how long arXiv asks to wait, and
// the shared throttle holds every queued download that long.
async function fetchDirect(pdfUrl) {
  await downloadThrottle.acquire();
  let response;
  let bytes;
  try {
    response = await fetch(pdfUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(120_000),
    });
    bytes = response.ok ? Buffer.from(await response.arrayBuffer()) : null;
  } catch (err) {
    throw downloadError(`PDF download failed: ${err.message}`);
  }
  const { status } = response;
  if (status !== 429 && status !== 503) return { status, bytes };
  const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after')) ?? 10000;
  downloadThrottle.rateLimited({ retryAfterMs });
  return { status, bytes, retryAfterMs };
}

// Downloads a PDF from arXiv: a direct fetch first, then Playwright when arXiv
// answers with a reCAPTCHA page. Other failures would repeat under Playwright,
// so they reach the client's retry ladder with their own status.
async function downloadPDF(pdfUrl) {
  console.log('Downloading PDF from:', pdfUrl);
  let result = await fetchDirect(pdfUrl);
  if (result.retryAfterMs !== undefined) {
    console.warn(
      `arXiv ${result.status} on direct fetch (retry-after ${result.retryAfterMs}ms); waiting and retrying once...`
    );
    result = await fetchDirect(pdfUrl);
  }
  if (!result.bytes) {
    throw downloadError(`Failed to download PDF: HTTP ${result.status}`, result);
  }
  if (isPDFResponse(result.bytes)) {
    console.log(`PDF downloaded via direct fetch: ${result.bytes.length} bytes`);
    return result.bytes;
  }

  console.warn('Direct fetch returned HTML/reCAPTCHA page, attempting Playwright fallback...');
  const playwrightMod = await tryImportPlaywright();
  if (!playwrightMod?.chromium) {
    console.warn(
      'Playwright unavailable — skipping paper. Install with: npx playwright install chromium'
    );
    throw new Error(PLAYWRIGHT_UNAVAILABLE_ERR);
  }
  return queuePlaywright(() => downloadPDFWithPlaywright(playwrightMod.chromium, pdfUrl));
}

// JSON schema for the PDF analysis response. Portable subset only; value
// constraints (minimum length, score range) enforced in validatePDFAnalysisResponse.
function pdfAnalysisJsonSchema() {
  return {
    type: 'object',
    required: [
      'summary',
      'keyFindings',
      'methodology',
      'limitations',
      'relevanceAssessment',
      'updatedScore',
      'keyFigure',
      'keyFigureReason',
    ],
    additionalProperties: false,
    properties: {
      summary: { type: 'string' },
      keyFindings: { type: 'string' },
      methodology: { type: 'string' },
      limitations: { type: 'string' },
      relevanceAssessment: { type: 'string' },
      updatedScore: { type: 'number' },
      keyFigure: { type: ['string', 'null'] },
      keyFigureReason: { type: ['string', 'null'] },
    },
  };
}

// The key-figure fields are optional in substance: a paper may have no
// figure worth showing, and an answer without them is still a full read.
// Keep a label only when it names a figure ("Figure 3", "Fig. S2").
function normalizeKeyFigure(parsed) {
  const label =
    typeof parsed.keyFigure === 'string' && figureNumber(parsed.keyFigure)
      ? parsed.keyFigure.trim()
      : null;
  const reason =
    label && typeof parsed.keyFigureReason === 'string' && parsed.keyFigureReason.trim()
      ? parsed.keyFigureReason.trim()
      : null;
  return { ...parsed, keyFigure: label, keyFigureReason: reason };
}

// Crop the named figure from the PDF already in memory and store it under
// reports/figures/. Best-effort: a miss costs the figure, never the analysis.
async function extractKeyFigure(pdfBytes, arxivId, label) {
  if (!pdfBytes || !label || !arxivId) return null;
  try {
    const crop = await cropFigure(pdfBytes, label);
    if (!crop) return null;
    const saved = await saveFigure(arxivId, {
      png: crop.png,
      label,
      caption: crop.caption,
      page: crop.page,
    });
    return saved ? { label, caption: crop.caption, page: crop.page } : null;
  } catch (err) {
    console.warn(`[analyze-pdf] could not crop ${label} of ${arxivId}:`, err.message);
    return null;
  }
}

function validatePDFAnalysisResponse(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    return { isValid: false, errors: ['Response is not a JSON object'] };
  }

  const errors = [];
  const requiredFields = [
    'summary',
    'keyFindings',
    'methodology',
    'limitations',
    'relevanceAssessment',
    'updatedScore',
  ];

  requiredFields.forEach((field) => {
    if (!(field in parsed)) {
      errors.push(`Missing required field: ${field}`);
    } else if (field === 'updatedScore') {
      if (typeof parsed[field] !== 'number' || parsed[field] < 0 || parsed[field] > 10) {
        errors.push(`updatedScore must be a number between 0 and 10`);
      }
    } else {
      if (typeof parsed[field] !== 'string' || parsed[field].length < 20) {
        errors.push(`${field} must be a string with meaningful content`);
      }
    }
  });

  return { isValid: errors.length === 0, errors };
}

const megabytes = (bytes) => (bytes / 1e6).toFixed(1);

// Prompt text that stands in for a PDF above MAX_PDF_BYTES.
function tooLargePdfNote(text) {
  const cut = text.length > MAX_PDF_TEXT_CHARS;
  return [
    '',
    'The PDF is too large to attach. The text extracted from it follows, without its images' +
      `${cut ? ', and the end of the paper is cut' : ''}. Name a key figure from its caption.`,
    '',
    '<paper_text>',
    text.slice(0, MAX_PDF_TEXT_CHARS),
    '</paper_text>',
  ].join('\n');
}

// SSRF guard: pdfUrl is client-controlled and fetched server-side. Without
// an allowlist the server could be pointed at internal/loopback/metadata
// endpoints. The Playwright fallback is already constrained to arxiv.org via
// the extracted ID; this brings the direct-fetch path in line.
const ALLOWED_PDF_HOSTS = new Set(['arxiv.org', 'www.arxiv.org', 'export.arxiv.org']);

function isAllowedPdfUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && ALLOWED_PDF_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

/**
 * Static cacheable prefix: scoring rubric + user profile.
 * Identical for every PDF call in a run with the same scoringCriteria.
 * Marked for Anthropic prompt caching.
 */

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const {
    pdfUrl,
    arxivId,
    scoringCriteria,
    originalScore,
    password,
    model,
    correctionPrompt,
    callModelMode,
    _testPdfBase64, // test escape hatch: skip download in NODE_ENV=test
  } = req.body ?? {};

  // Resolve auth + API key
  const modelConfig = MODEL_REGISTRY[model];
  if (!modelConfig) {
    return res.status(400).json({ error: `Unsupported model: ${model}` });
  }
  const provider = modelConfig.provider.toLowerCase();
  const modelApiId = modelConfig.apiId ?? model;

  // Authenticate BEFORE any arXiv download or headless-Chromium launch. The
  // shared route auth below lets any non-empty apiKey skip the password (the
  // BYOK path); a bogus key would only be rejected by the provider AFTER this
  // route had already pulled the PDF through the shared arXiv throttle and
  // possibly started Chromium — so anyone who can reach the server could
  // drive both. Require the valid ACCESS_PASSWORD, or a client key with the
  // resolved provider's published shape (lib/auth/apiKeyShape.js).
  const clientApiKey = req.body.apiKey;
  const passwordOk =
    typeof password === 'string' && password !== '' && checkAccessPassword(password);
  if (!passwordOk && !isPlausibleApiKey(provider, clientApiKey)) {
    const error = password
      ? 'invalid password'
      : clientApiKey
        ? `apiKey is not a valid ${provider} key`
        : 'missing credentials';
    return res.status(401).json({ error });
  }

  // Shared route auth (password gate → env-key resolution → callMode →
  // fixture-aware missing-credentials check); see lib/llm/resolveRouteAuth.js.
  const auth = resolveRouteAuth({
    apiKey: req.body.apiKey,
    password,
    provider,
    callModelMode,
    messages: { missingCredentials: 'missing credentials' },
  });
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }
  const { apiKey, callMode } = auth;

  const structuredOutput = {
    name: 'pdf_analysis',
    description: 'Aparture PDF deep-analysis result',
    schema: pdfAnalysisJsonSchema(),
  };

  try {
    let responseText;
    let parsed;
    // The PDF's bytes, kept for the key-figure crop after the model answers.
    let pdfBytes = null;
    // Stays null when the PDF is too large to send and the model reads its text.
    let base64Data = null;

    // Token usage summed across every provider call this request makes
    // (initial + backend auto-correction), returned on the 200 body so the
    // client can accumulate per-stage cost.
    const { usage, addUsage } = createUsageAccumulator();

    if (correctionPrompt) {
      // Client-triggered correction: text-only, no PDF, but still force schema.
      const result = await callModel(
        {
          provider,
          model: modelApiId,
          prompt: process.env.APARTURE_TEST_PROMPT_OVERRIDE ?? correctionPrompt,
          cachePrefix: '',
          cacheable: false,
          apiKey,
          structuredOutput,
        },
        callMode
      );
      responseText = result.text;
      parsed = extractParsed(result);
      addUsage(result);
    } else {
      // Main PDF path
      // Test escape hatch: skip real download in test environment
      if (_testPdfBase64 && process.env.NODE_ENV === 'test') {
        pdfBytes = Buffer.from(_testPdfBase64, 'base64');
      } else {
        if (!isAllowedPdfUrl(pdfUrl)) {
          return res.status(400).json({
            error: `pdfUrl must be an https URL on one of: ${[...ALLOWED_PDF_HOSTS].join(', ')}`,
          });
        }
        pdfBytes = await loadPdf(pdfUrl, () => downloadPDF(pdfUrl));
      }

      const rubric = await loadRubricPrompt(
        'rubric-pdf.md',
        { profile: scoringCriteria ?? '' },
        // Guard against `originalScore` being absent — String(undefined)
        // would otherwise substitute the literal "undefined" into the prompt.
        { originalScore: String(originalScore ?? '') }
      );
      const { cachePrefix } = rubric;
      let { variableTail } = rubric;
      if (pdfBytes.length <= MAX_PDF_BYTES) {
        base64Data = pdfBytes.toString('base64');
      } else {
        const text = await pdfText(pdfBytes).catch(() => '');
        if (text.length < MIN_PDF_TEXT_CHARS) {
          return res.status(413).json({
            error: 'PDF too large',
            details: `The PDF is ${megabytes(pdfBytes.length)} MB, above the limit of ${megabytes(MAX_PDF_BYTES)} MB, and it has too little readable text to send in its place`,
          });
        }
        variableTail += tooLargePdfNote(text);
      }
      const cacheable = provider === 'anthropic';
      // APARTURE_TEST_PROMPT_OVERRIDE replaces the variable tail for fixture-based
      // tests. When the override is active (or when running in fixture mode),
      // disable caching so the fixture hash keys only on
      // {provider, model, prompt, apiKey} — a predictable value.
      const promptOverride = process.env.APARTURE_TEST_PROMPT_OVERRIDE;
      const isFixture = callMode.mode === 'fixture';
      const useCaching = cacheable && !isFixture && !promptOverride;
      // When not caching, the rubric + profile must be in `prompt` or the
      // model never sees them (variableTail alone is just the per-paper tail).
      const finalPrompt =
        promptOverride ?? (useCaching ? variableTail : cachePrefix + variableTail);

      const result = await callModel(
        {
          provider,
          model: modelApiId,
          prompt: finalPrompt,
          pdfBase64: base64Data,
          cachePrefix: useCaching ? cachePrefix : '',
          cacheable: useCaching,
          apiKey,
          structuredOutput,
        },
        callMode
      );
      responseText = result.text;
      parsed = extractParsed(result);
      addUsage(result);

      // Backend auto-correction: re-submit the PDF + prompt with an error hint
      // appended, so the model has full context to re-analyze (not just the
      // broken prose from the first attempt).
      const validation = validatePDFAnalysisResponse(parsed);
      if (!validation.isValid) {
        console.log('Initial PDF analysis response validation failed:', validation.errors);
        const errorHint = [
          '',
          '# RETRY NOTICE',
          'Your previous output had these issues:',
          ...validation.errors.map((e) => `- ${e}`),
          'Regenerate the complete response now, producing a single JSON object with',
          'all six required fields (summary, keyFindings, methodology, limitations,',
          'relevanceAssessment, updatedScore).',
        ].join('\n');
        // Retry is always uncached, so the body must be self-contained: it
        // always inlines the rubric + profile prefix (the Anthropic adapter
        // ignores cachePrefix when cacheable is false, so cachePrefix here
        // would be silently dropped for live Anthropic). See buildRetryPrompt.
        const retryBody = buildRetryPrompt({ promptOverride, cachePrefix, variableTail });
        const retryPrompt = retryBody + errorHint;
        const correctedResult = await callModel(
          {
            provider,
            model: modelApiId,
            prompt: retryPrompt,
            pdfBase64: base64Data,
            cachePrefix: '',
            cacheable: false,
            apiKey,
            structuredOutput,
          },
          callMode
        );
        responseText = correctedResult.text;
        parsed = extractParsed(correctedResult);
        addUsage(correctedResult);
      }
    }

    // Final validation — fail hard so the client's makeRobustAPICall triggers
    // its retry loop instead of silently accepting bad data.
    const finalValidation = validatePDFAnalysisResponse(parsed);
    if (!finalValidation.isValid) {
      return res.status(502).json({
        error: 'PDF analysis validation failed after correction',
        errors: finalValidation.errors,
        rawResponse: responseText,
      });
    }

    const analysis = normalizeKeyFigure(parsed);
    analysis.figure = await extractKeyFigure(pdfBytes, arxivId, analysis.keyFigure);
    if (pdfBytes && base64Data === null) analysis.source = 'text';

    res.status(200).json({
      analysis,
      rawResponse: responseText,
      tokensIn: usage.tokensIn,
      tokensOut: usage.tokensOut,
      cacheReadTok: usage.cacheReadTok,
    });
  } catch (error) {
    // Graceful degradation: PDF requires reCAPTCHA bypass but Playwright is
    // not installed. Return a structured 422 so the pipeline can skip this
    // paper and aggregate the skip in the run summary, rather than logging
    // it as a hard error.
    if (error?.message === PLAYWRIGHT_UNAVAILABLE_ERR) {
      return res.status(422).json({
        error: PLAYWRIGHT_UNAVAILABLE_ERR,
        arxivId: req.body?.arxivId,
        title: req.body?.title,
      });
    }
    // Genuine PDF-download failure (not a reCAPTCHA interstitial): forward
    // the upstream HTTP status when we have one — a 429/503 lets the client
    // build a RateLimitError; a 404 surfaces as itself — otherwise 502 for
    // network-level failures (timeout, DNS). `provider` keeps the client
    // from blaming the model provider and pausing its workers.
    if (error?.isPdfDownloadError) {
      const status =
        Number.isInteger(error.upstreamStatus) && error.upstreamStatus >= 400
          ? error.upstreamStatus
          : 502;
      return res.status(status).json({
        error: 'Failed to download PDF',
        provider: 'arXiv',
        details: error.message,
        // 429/503 carry arXiv's Retry-After through to the client so
        // parseRouteError builds a RateLimitError with the real pause.
        ...(error.retryAfterMs != null ? { retryAfterMs: error.retryAfterMs } : {}),
      });
    }
    console.error('Error analyzing PDF:', error);
    if (sendRefusalErrorResponse(res, error)) return;
    if (sendProviderErrorResponse(res, error)) return;
    res.status(500).json({
      error: 'Failed to analyze PDF',
      details: error.message,
    });
  }
}
