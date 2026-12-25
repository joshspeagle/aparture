// Client-side briefing generation orchestrator.
// Extracted from components/ArxivAnalyzer.js (Phase 1.5.1 F4a).
//
// Owns the full flow: map papers → quick-summary fan-out → synthesize →
// hallucination check → optional retry → persist via saveBriefing.
// All React state updates go through injected setters; the module itself
// has no React imports and is unit-testable in isolation.

import { DEFAULT_MODEL_ID, MODEL_REGISTRY } from '../../utils/models.js';
import { localDateStr } from '../dates.js';
import { composeFullReport } from './composeFullReport.js';
import { parseRouteError, RateLimitError } from './RateLimitError.js';
import { isContentRefusal } from './ContentRefusalError.js';
import { AnalysisWorkerPool, getLLMBarrier } from './rateLimit.js';
import { isTestFeedback } from '../profile/feedbackStatus.js';
import { profileWithNotes } from '../profile/editorialNotes.js';

const LAST_RUN_CACHE_KEY = 'aparture-last-analysis-run';

export function resolveProvider(modelId) {
  const modelCfg = MODEL_REGISTRY[modelId];
  const rawProvider = modelCfg?.provider ?? 'Google';
  return rawProvider.toLowerCase();
}

export function mapFinalRankingToBriefingPapers(
  finalRanking,
  feedbackEvents = [],
  { includeTestFeedback = false } = {}
) {
  // Build a per-paper engagement index from feedback events.
  // Stars and dismissals use latest-wins; comments are append-only.
  // Feedback given during a Dry Run / Minimal Test reacts to mock or test
  // data; it shapes only another mock generation, never a real briefing
  // (dry runs fetch the real day's listing, so a dry-run star would
  // otherwise mark the same paper starred in that day's real run).
  const engagementByPaper = new Map();
  for (const e of feedbackEvents) {
    if (!e.arxivId) continue;
    if (!includeTestFeedback && isTestFeedback(e)) continue;
    const entry = engagementByPaper.get(e.arxivId) ?? {
      starred: false,
      dismissed: false,
      comments: [],
    };
    if (e.type === 'star') {
      entry.starred = true;
      entry.dismissed = false;
    }
    if (e.type === 'dismiss') {
      entry.dismissed = true;
      entry.starred = false;
    }
    // Paper-comment events carry the user's words in `text` (see
    // hooks/useFeedback.js addPaperComment). This used to read `e.comment`,
    // a field no event has ever had, so not one comment reached the
    // synthesizer while the briefing card still listed it as if it had.
    if (e.type === 'paper-comment') {
      const text = typeof e.text === 'string' ? e.text.trim() : '';
      if (text) entry.comments.push(text);
    }
    engagementByPaper.set(e.arxivId, entry);
  }

  return finalRanking.map((p) => {
    const arxivId = p.arxivId ?? p.id;
    const paper = {
      arxivId,
      title: p.title,
      abstract: p.abstract ?? '',
      score: p.score ?? p.finalScore ?? 0,
      scoringJustification:
        p.scoreJustification ?? p.justification ?? p.deepAnalysis?.relevanceAssessment ?? '',
      fullReport: composeFullReport(p),
    };
    const engagement = engagementByPaper.get(arxivId);
    if (engagement) {
      paper.engagement = {
        starred: engagement.starred,
        dismissed: engagement.dismissed,
        ...(engagement.comments.length > 0 ? { comments: engagement.comments } : {}),
      };
    }
    return paper;
  });
}

// Author list for the quick-summary prompt's "Authors: {{authors}}" line
// (pages/api/analyze-pdf-quick.js joins the array with ", "). The briefing
// papers never carried authors, so the line was always empty. Large
// collaborations are cut to the first ten plus a count. Exported for tests.
export const MAX_PROMPT_AUTHORS = 10;
export function formatAuthorsForPrompt(authors, max = MAX_PROMPT_AUTHORS) {
  const list = Array.isArray(authors)
    ? authors.filter((a) => typeof a === 'string' && a.trim()).map((a) => a.trim())
    : typeof authors === 'string' && authors.trim()
      ? [authors.trim()]
      : [];
  if (list.length <= max) return list;
  return [...list.slice(0, max), `et al. (${list.length} authors)`];
}

// The reader's notes for this briefing: Gate 3 (pre-briefing review) notes,
// saved as general comments with origin 'pre-briefing' and stamped with the
// day they were written. Today's notes go to /api/synthesize, which appends
// them as editorial instructions. Test-run notes only reach a mock run.
// Exported for direct unit testing.
export function collectReaderNotes(
  feedbackEvents,
  briefingDate,
  { includeTestFeedback = false } = {}
) {
  if (!Array.isArray(feedbackEvents)) return [];
  return feedbackEvents
    .filter(
      (e) =>
        e?.type === 'general-comment' &&
        e.origin === 'pre-briefing' &&
        e.briefingDate === briefingDate &&
        (includeTestFeedback || !isTestFeedback(e))
    )
    .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0))
    .map((e) => (typeof e.text === 'string' ? e.text.trim() : ''))
    .filter(Boolean);
}

// Generate per-paper quick summaries via an N-wide worker pool. Returns a
// map keyed by arxivId. Failures on individual papers are non-fatal — the
// batch completes and the briefing still runs, just with fewer inline
// expansions — but each paper gets one retry (429/503 honor the provider's
// Retry-After via the shared per-provider barrier) and any remaining
// failures are surfaced as an "N/M quick summaries failed" status line
// instead of being silently swallowed. The pool keeps all N lanes busy (no
// straggler serialization at chunk boundaries) and stops dispatching when
// abortSignal fires. Exported for direct unit testing.
export async function generateQuickSummaries({
  papers,
  provider,
  modelId,
  password,
  concurrency,
  abortSignal,
  addStatus = () => {},
  // Optional (entry) callback for recording a safety-classifier refusal into
  // the run's refusals slice. No-op default, same as addStatus/onUsage.
  onRefusal = () => {},
  // Optional (stage, model, {tokensIn, tokensOut, cacheReadTok}) callback for
  // per-stage cost accumulation. Never called on the mock (dry-run) path.
  onUsage = () => {},
  mockTester = null,
}) {
  const quickById = {};
  const papersWithReports = papers.filter((p) => p.fullReport);
  let failedCount = 0;

  // Dry-run path: fully mocked — no fetch, no retry ladder, no shared
  // rate-limit barrier. Sequential is fine because mock latency is tens of
  // milliseconds; abort/pause handling lives inside the mock itself.
  if (mockTester) {
    for (const p of papersWithReports) {
      if (abortSignal?.aborted) return quickById;
      quickById[p.arxivId] = await mockTester.mockQuickSummary(p);
    }
    return quickById;
  }

  const requestSummary = async (p) => {
    const res = await fetch('/api/analyze-pdf-quick', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        paper: p,
        fullReport: p.fullReport,
        provider,
        model: modelId,
        password,
      }),
      signal: abortSignal ?? undefined,
    });
    // 429/503 → RateLimitError with retryAfterMs; other non-OK → Error
    // carrying the route's actual details string.
    if (!res.ok) await parseRouteError(res, provider);
    return await res.json();
  };

  // Shared per-provider barrier — the same instance the pipeline stages use
  // via barrierFor, so a 429 here pauses sibling workers (and vice versa)
  // instead of piling onto an already rate-limited provider.
  const barrier = getLLMBarrier(provider);

  // The pool clamps concurrency to 1–20, so a corrupted config can't stall
  // the run or drown the provider in simultaneous requests.
  const pool = new AnalysisWorkerPool({
    concurrency: concurrency ?? 5,
    abortSignal,
    barrierFor: () => barrier,
    cacheWarmup: provider === 'anthropic',
  });
  await pool.run(papersWithReports, async (p) => {
    try {
      let json;
      try {
        json = await requestSummary(p);
      } catch (err) {
        // Aborted mid-flight: not a failure, and retrying is pointless.
        if (abortSignal?.aborted) return;
        // A refusal is deterministic — the manual retry below would ask the
        // same classifier the same question and get the same no, billing the
        // input tokens again. Record and re-throw to the non-fatal catch.
        if (isContentRefusal(err)) {
          onRefusal({
            stage: 'quickSummary',
            scope: p.title ?? p.arxivId,
            provider: err.provider,
            model: err.model,
            category: err.category,
            raw: err.raw,
          });
          throw err;
        }
        // One retry. Rate limits signal the shared barrier first, then wait
        // out the provider's Retry-After window before re-requesting.
        if (err instanceof RateLimitError) {
          barrier.rateLimited({ retryAfterMs: err.retryAfterMs ?? 5000 });
          await barrier.acquire(abortSignal);
          if (abortSignal?.aborted) return;
        }
        json = await requestSummary(p);
      }
      quickById[p.arxivId] = json.quickSummary;
      onUsage('quickSummary', modelId, json);
    } catch (err) {
      // Non-fatal: a single paper's quick summary failing does not block
      // the rest of the batch or the main synthesis call — but the failure
      // is counted and surfaced below rather than silently swallowed.
      if (abortSignal?.aborted) return;
      failedCount += 1;
      console.warn(`[briefing] Quick summary failed for ${p.arxivId}:`, err?.message ?? err);
    }
  });

  if (failedCount > 0) {
    addStatus(
      `Warning: ${failedCount}/${papersWithReports.length} quick summaries failed — ` +
        `the briefing will run with a reduced grounding corpus`
    );
  }

  return quickById;
}

// The /api/synthesize 502 body for a structured-output miss. Thinking-enabled
// models occasionally emit a text-only response (no tool_use block), which
// the route surfaces with exactly this error string.
const NO_STRUCTURED_OUTPUT_ERROR = 'model did not return structured output';

// Exported for direct unit testing of the no-structured-output retry.
export async function callSynthesize({
  profile,
  papers,
  provider,
  modelId,
  password,
  retryHint = null,
  readerNotes = [],
  signal = null,
}) {
  const body = {
    profile,
    papers,
    provider,
    model: modelId,
    password,
  };
  if (retryHint) body.retryHint = retryHint;
  if (Array.isArray(readerNotes) && readerNotes.length > 0) body.readerNotes = readerNotes;
  const doFetch = () =>
    fetch('/api/synthesize', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: signal ?? undefined,
    });

  let res = await doFetch();

  // One re-attempt when the model returned no structured output — a known
  // intermittent failure mode of thinking-enabled models (tool_choice must be
  // 'auto' when thinking is on, so the tool call cannot be forced). Mirrors
  // the one-shot validation-retry pattern the rubric routes use; without it a
  // single text-only response kills the entire run's briefing after all the
  // per-paper spend.
  if (res.status === 502 && !signal?.aborted) {
    let errBody = {};
    try {
      errBody = await res.json();
    } catch {
      // Non-JSON 502 (proxy HTML etc.) — fall through to the error path below.
    }
    if (errBody?.error === NO_STRUCTURED_OUTPUT_ERROR) {
      console.warn('[briefing] synthesize returned no structured output; retrying once');
      res = await doFetch();
    } else if (!res.ok) {
      // Body already consumed — parseRouteError can't re-read it, so throw
      // the equivalent error here (same message preference: details > error).
      throw new Error(errBody.details || errBody.error || `${provider} request failed (502)`);
    }
  }

  if (!res.ok) {
    // Surfaces actual provider message (e.g. "google: rate limited (429) — retry in 23s")
    // instead of the bare "synthesis failed".
    await parseRouteError(res, provider);
  }
  return await res.json();
}

// The claims check is non-fatal: if the route fails we return null and the
// caller keeps the briefing, reporting it as unaudited. `onFailure` receives
// a short reason for the run log. The corpus is the writer's own paper
// objects, so the route can render exactly what synthesis saw
// (lib/synthesis/checkCorpus.js). Exported for direct unit testing.
export async function callCheckBriefing({
  briefingObj,
  papers,
  provider,
  modelId,
  password,
  signal = null,
  onFailure = () => {},
}) {
  const corpus = papers.map((p) => ({
    arxivId: p.arxivId,
    title: p.title,
    abstract: p.abstract,
    score: p.score,
    scoringJustification: p.scoringJustification,
    fullReport: p.fullReport,
    ...(p.engagement ? { engagement: p.engagement } : {}),
  }));
  let res;
  try {
    res = await fetch('/api/check-briefing', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        briefing: briefingObj,
        papers: corpus,
        provider,
        model: modelId,
        password,
      }),
      signal: signal ?? undefined,
    });
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') throw err;
    onFailure(`network error: ${err?.message ?? err}`);
    return null;
  }
  // Parse defensively: a non-JSON proxy error (e.g. a 502/504 HTML body from a
  // gateway) would throw here, and must not fail the whole briefing.
  let json = null;
  try {
    json = await res.json();
  } catch {
    onFailure(`HTTP ${res.status}, response was not JSON`);
    return null;
  }
  if (!res.ok) {
    onFailure(json?.error ? `HTTP ${res.status}: ${json.error}` : `HTTP ${res.status}`);
    return null;
  }
  return json;
}

// Editor's questions for a saved briefing (pages/api/editor-questions.js).
// Non-fatal like the claims check: any failure means "no questions today".
export async function callEditorQuestions({
  profile,
  papers,
  nearMisses,
  feedbackEvents,
  provider,
  modelId,
  password,
  signal = null,
}) {
  let res;
  try {
    res = await fetch('/api/editor-questions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        profile,
        papers,
        nearMisses,
        feedbackEvents,
        provider,
        model: modelId,
        password,
      }),
      signal: signal ?? undefined,
    });
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') throw err;
    return null;
  }
  try {
    const json = await res.json();
    return res.ok && Array.isArray(json?.questions) ? json : null;
  } catch {
    return null;
  }
}

// The papers the editor's questions may cite: the briefing's own cards
// (score + pitch) and the highest-scored papers left out of it.
const NEAR_MISS_LIMIT = 15;
function editorQuestionInputs(briefing, results) {
  const briefed = (briefing?.papers ?? []).map((p) => ({
    arxivId: p.arxivId,
    title: p.title,
    score: p.score,
    pitch: p.onelinePitch,
  }));
  const inBriefing = new Set(briefed.map((p) => p.arxivId));
  const nearMisses = [...(results?.scoredPapers ?? [])]
    .map((p) => ({
      arxivId: p.arxivId ?? p.id,
      title: p.title,
      score: p.finalScore ?? p.score,
    }))
    .filter((p) => p.arxivId && !inBriefing.has(p.arxivId) && typeof p.score === 'number')
    .sort((a, b) => b.score - a.score)
    .slice(0, NEAR_MISS_LIMIT);
  return { briefed, nearMisses };
}

// Recent, real feedback the questions should take into account (and
// answers already given, so a question isn't asked twice).
const QUESTION_FEEDBACK_LIMIT = 40;
function editorQuestionFeedback(feedbackEvents) {
  const relevant = new Set(['star', 'dismiss', 'paper-comment', 'general-comment', 'answer']);
  return feedbackEvents
    .filter((e) => relevant.has(e.type) && !isTestFeedback(e))
    .slice(-QUESTION_FEEDBACK_LIMIT);
}

function cacheLastAnalysisRun(finalRanking, quickById) {
  try {
    const cachedPapers = finalRanking.map((p) => {
      const arxivId = p.arxivId ?? p.id;
      return {
        arxivId,
        title: p.title,
        abstract: p.abstract ?? '',
        score: p.score ?? p.finalScore ?? 0,
        scoringJustification:
          p.scoreJustification ?? p.justification ?? p.deepAnalysis?.relevanceAssessment ?? '',
        fullReport: composeFullReport(p),
        quickSummary: quickById?.[arxivId] ?? '',
      };
    });
    window.localStorage.setItem(
      LAST_RUN_CACHE_KEY,
      JSON.stringify({ papers: cachedPapers, timestamp: Date.now() })
    );
  } catch (e) {
    console.warn('[Phase 1.5] Failed to cache last analysis run for preview:', e);
  }
}

// Note on value snapshots: config-derived primitives (briefingRetryOnYes,
// briefingRetryOnMaybe, briefingModel, pdfModel) are captured at call time
// and intentionally frozen for the duration of the async flow. Retry
// checkbox toggles made during an in-flight briefing will NOT take effect
// on the current run — that matches the user's mental model ("toggle now
// applies to the next run") and avoids surprise mid-flight behavior.
export async function runBriefingGeneration({
  results,
  briefingModel,
  pdfModel,
  quickSummaryModel,
  quickSummaryConcurrency,
  briefingRetryOnYes = true,
  briefingRetryOnMaybe = false,
  profile,
  password,
  feedbackEvents = [],
  filterResults = null,
  saveBriefing,
  generationMetadata = null,
  setSynthesizing,
  setSynthesisError,
  setBriefingCheckResult,
  setBriefingStage,
  setQuickSummariesById,
  setFullReportsById,
  addStatus = () => {},
  // Optional (entry) callback used to record a safety-classifier refusal
  // into the run's refusals slice. Same no-op-default convention as
  // addStatus/onUsage so existing call sites and tests keep working.
  onRefusal = () => {},
  // Optional (stage, model, usage) callback for per-stage cost accumulation.
  // Fires for quick summaries, synthesis, and the hallucination check on
  // live runs only — the mock (dry-run) path reports no usage.
  onUsage = () => {},
  abortSignal = null,
  // Ask up to two questions at the end of the briefing (config.editorQuestions).
  editorQuestionsEnabled = true,
  // Dry-run only: a MockAPITester instance. When present, quick summaries,
  // synthesis, and the hallucination check all use its mock methods instead
  // of fetching the real routes — a dry run must never bill the user (or
  // 401 on a keyless install). The saved briefing flows through the same
  // saveBriefing path so the UI renders it identically.
  mockTester = null,
}) {
  setSynthesizing(true);
  setSynthesisError(null);
  setBriefingCheckResult(null);
  setBriefingStage('synthesizing');
  // Same abort error shape the pipeline uses, checked between phases so a
  // stop click doesn't leave the multi-minute synthesize → check → retry
  // chain running to completion.
  const throwIfAborted = () => {
    if (abortSignal?.aborted) throw new Error('Operation aborted');
  };
  try {
    const finalRanking = results?.finalRanking ?? [];
    if (finalRanking.length === 0) {
      throw new Error('No final-ranking papers available to synthesize.');
    }

    // Falls back to pdfModel for legacy configs that predate briefingModel.
    const modelId = briefingModel ?? pdfModel ?? DEFAULT_MODEL_ID;
    const provider = resolveProvider(modelId);

    // Quick-summary model is independent of the synthesis model — it runs
    // a text-compression task that benefits from being small + cheap. Falls
    // back to briefingModel for legacy configs that predate this slot.
    const quickModelId = quickSummaryModel ?? modelId;
    const quickProvider = resolveProvider(quickModelId);

    const papers = mapFinalRankingToBriefingPapers(finalRanking, feedbackEvents, {
      includeTestFeedback: Boolean(mockTester),
    });
    const readerNotes = collectReaderNotes(feedbackEvents, localDateStr(), {
      includeTestFeedback: Boolean(mockTester),
    });

    // Populate fullById synchronously (no network calls).
    const fullById = {};
    for (const p of papers) {
      fullById[p.arxivId] = p.fullReport;
    }
    // Key figures cropped during the PDF read. The card loads each image
    // from /api/figures/<arxivId>; this holds its label and caption.
    const figuresById = {};
    for (const p of finalRanking) {
      const fig = p.deepAnalysis?.figure;
      if (fig?.label) {
        figuresById[p.arxivId ?? p.id] = { ...fig, reason: p.deepAnalysis.keyFigureReason ?? null };
      }
    }

    // The quick-summary request also carries the authors its prompt asks
    // for. (Only that request: the synthesis payload keeps its shape.)
    const authorsById = new Map(
      finalRanking.map((p) => [p.arxivId ?? p.id, formatAuthorsForPrompt(p.authors)])
    );
    const quickById = await generateQuickSummaries({
      papers: papers.map((p) => ({ ...p, authors: authorsById.get(p.arxivId) ?? [] })),
      provider: quickProvider,
      modelId: quickModelId,
      password,
      concurrency: quickSummaryConcurrency,
      abortSignal,
      onRefusal,
      addStatus,
      onUsage,
      mockTester,
    });
    throwIfAborted();
    setQuickSummariesById(quickById);
    setFullReportsById(fullById);

    // Quick summaries are reader-facing only. The writer grounds per-paper
    // claims in each paper's abstract and full report (prompts/synthesis.md),
    // and the claims audit checks the briefing against that same corpus
    // (lib/synthesis/checkCorpus.js). A quick summary is a cheaper model's
    // shortening of the full report, so passing it too would add unaudited
    // text to the writer's sources without adding information.
    const synthesisPapers = papers;

    // Dry-run dispatch, consolidated: every synthesize/check call and every
    // usage report below goes through these three closures, so the
    // "mockTester means zero fetches, zero usage" invariant lives in exactly
    // one place instead of five inline ternaries. (Quick summaries keep
    // their own mock branch inside generateQuickSummaries — the live path
    // there is a worker pool, not a single call.) callSynthesize ignores a
    // null retryHint. The check route returns tokensIn/tokensOut too; both
    // synthesis and the check run on the same model, so they accumulate
    // into one briefing stage.
    const doSynthesize = (retryHint = null) =>
      mockTester
        ? mockTester.mockSynthesize(synthesisPapers)
        : callSynthesize({
            profile: profileWithNotes(profile.content, profile.notes, 'writing'),
            papers: synthesisPapers,
            provider,
            modelId,
            password,
            retryHint,
            readerNotes,
            signal: abortSignal,
          });
    const doCheck = (briefingObj, onFailure) =>
      mockTester
        ? mockTester.mockCheckBriefing()
        : callCheckBriefing({
            briefingObj,
            papers,
            provider,
            modelId,
            password,
            signal: abortSignal,
            onFailure,
          });
    // A claims check that fails to run is tried once more, then reported:
    // a briefing must never look audited when it wasn't. checkError holds
    // the reason the LAST check of the briefing being saved did not run.
    let checkError = null;
    const runCheck = async (briefingObj) => {
      let reason = null;
      const note = (r) => {
        reason = r;
      };
      let result = await doCheck(briefingObj, note);
      if (!result && !mockTester) {
        throwIfAborted();
        result = await doCheck(briefingObj, note);
      }
      checkError = result ? null : (reason ?? 'the check returned no result');
      return result;
    };
    const emitUsage = (json) => {
      if (!mockTester && json) onUsage('briefing', modelId, json);
    };

    // First synthesis pass
    const synthJson = await doSynthesize();
    let finalBriefing = synthJson.briefing;
    let finalCheck = null;
    let retried = false;
    emitUsage(synthJson);

    // Hallucination check + optional retry
    throwIfAborted();
    setBriefingStage('checking');
    finalCheck = await runCheck(finalBriefing);
    emitUsage(finalCheck);

    if (finalCheck) {
      const shouldRetry =
        (finalCheck.verdict === 'YES' && briefingRetryOnYes) ||
        (finalCheck.verdict === 'MAYBE' && briefingRetryOnMaybe);

      if (shouldRetry) {
        throwIfAborted();
        setBriefingStage('retrying');
        const retryHint = `A hallucination check on your previous briefing returned ${finalCheck.verdict}. Reason: ${finalCheck.justification} Ground all claims strictly in the provided source material this time.`;
        try {
          // The mock check always returns a passing verdict so this branch
          // is unreachable on a dry run today, but doSynthesize/doCheck keep
          // the mock guard so the "mockTester means zero fetches" invariant
          // survives future changes to the mock verdict.
          const retryJson = await doSynthesize(retryHint);
          finalBriefing = retryJson.briefing;
          emitUsage(retryJson);
          // Re-run the check on the retry so the badge reflects the final
          // state. If the re-check does not run, the earlier verdict
          // describes a briefing that is no longer the one being saved, so
          // drop it and report the revised briefing as unaudited.
          setBriefingStage('checking');
          const recheck = await runCheck(finalBriefing);
          emitUsage(recheck);
          finalCheck = recheck;
          retried = true;
        } catch (retryErr) {
          // An abort is not a retry failure — let the outer catch re-throw it.
          if (abortSignal?.aborted) throw retryErr;
          console.warn('[Phase 1.5.1] Retry synthesis failed, keeping original:', retryErr);
        }
      }
    }

    // Editor's questions: asked about the briefing being saved, after its
    // final check. Never blocks or fails the briefing.
    let editorQuestions = [];
    if (editorQuestionsEnabled) {
      throwIfAborted();
      setBriefingStage('asking');
      const { briefed, nearMisses } = editorQuestionInputs(finalBriefing, results);
      const questionsJson = mockTester
        ? await mockTester.mockEditorQuestions(briefed)
        : await callEditorQuestions({
            profile: profileWithNotes(profile.content, profile.notes, 'writing'),
            papers: briefed,
            nearMisses,
            feedbackEvents: editorQuestionFeedback(feedbackEvents),
            provider,
            modelId,
            password,
            signal: abortSignal,
          });
      emitUsage(questionsJson);
      editorQuestions = questionsJson?.questions ?? [];
    }

    throwIfAborted();
    if (checkError) {
      addStatus(`⚠️ Claims check did not run (${checkError}). This briefing is unaudited.`);
    }
    setBriefingCheckResult(finalCheck ? { ...finalCheck, retried } : null);
    setBriefingStage(null);

    // LOCAL calendar day, not UTC — "today's briefing" means today on the
    // user's wall clock (see lib/dates.js for the UTC-drift rationale).
    const today = localDateStr();
    // Attach the hallucination check result to metadata so it persists
    // with the briefing entry in localStorage (previously transient
    // Zustand state lost on refresh).
    const metadataWithCheck = generationMetadata
      ? {
          ...generationMetadata,
          hallucinationCheck: finalCheck ? { ...finalCheck, retried } : null,
          ...(checkError ? { hallucinationCheckError: checkError } : {}),
        }
      : undefined;
    // Build pipeline archive: filter buckets + scored papers (with their
    // adjustment trail) for retroactive "why did/didn't this paper appear?"
    // inspection. Persisted alongside the briefing so it survives refresh.
    const pipelineArchive = {
      filterResults: filterResults
        ? {
            total: filterResults.total ?? 0,
            yes: filterResults.yes ?? [],
            maybe: filterResults.maybe ?? [],
            no: filterResults.no ?? [],
          }
        : null,
      scoredPapers: results?.scoredPapers ?? [],
      finalRanking: results?.finalRanking ?? [],
    };

    await saveBriefing(today, finalBriefing, metadataWithCheck, {
      quickSummariesById: quickById,
      fullReportsById: fullById,
      ...(Object.keys(figuresById).length > 0 ? { figuresById } : {}),
      pipelineArchive,
      ...(editorQuestions.length > 0 ? { editorQuestions } : {}),
    });

    // Cache last analysis run to localStorage for in-session restore flows
    cacheLastAnalysisRun(finalRanking, quickById);
  } catch (err) {
    // Abort is not a synthesis failure. Normalize fetch's AbortError to the
    // pipeline's abort shape and re-throw so the caller's abort handling
    // (which suppresses the error) takes over instead of surfacing it.
    if (
      abortSignal?.aborted ||
      err?.name === 'AbortError' ||
      err?.message === 'Operation aborted'
    ) {
      throw new Error('Operation aborted');
    }
    // A safety-classifier refusal can't be skipped here the way a single
    // paper can — synthesis is one call for the whole briefing, so there is
    // no partial result to fall back to. Say plainly what happened and what
    // to change, instead of surfacing a bare provider string.
    if (isContentRefusal(err)) {
      onRefusal({
        stage: 'briefing',
        scope: 'briefing synthesis',
        provider: err.provider,
        model: err.model,
        category: err.category,
        raw: err.raw,
      });
      setSynthesisError(
        `${err.provider ?? 'The provider'} declined to generate the briefing (${err.category ?? 'unknown'}). ` +
          `The papers and their analyses are unaffected — only the synthesis step failed. ` +
          `Try a different briefingModel, or set refusalPolicy to 'fallback' with a refusalFallbackModel.`
      );
    } else {
      setSynthesisError(String(err?.message ?? err));
    }
  } finally {
    setSynthesizing(false);
    setBriefingStage(null);
  }
}
