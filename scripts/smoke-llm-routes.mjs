#!/usr/bin/env node
// Minimal live smoke test for the LLM-backed API routes, for every provider.
// The podcast routes (podcast-script, podcast-speech, send-to-notebook) are left
// out: they write episodes to disk, bill speech, or create notebooks.
//
// Usage:
//   node scripts/smoke-llm-routes.mjs [flags...]
//
// Flags (all optional, comma-separated values):
//   --only=route1,route2              limit to specific routes
//   --providers=anthropic,google      limit to specific providers
//   --model-anthropic=<user-facing-id>   override batch + briefing model for Anthropic
//   --model-google=<user-facing-id>      override batch + briefing model for Google
//   --model-openai=<user-facing-id>      override batch + briefing model for OpenAI
//   --model-xai=<user-facing-id>         override batch + briefing model for xAI
//   --model-openrouter=<user-facing-id>  override batch + briefing model for OpenRouter
//   --model-own-server=<user-facing-id>  override the first model in APARTURE_LLM_MODELS
//   --batch-model-<provider>=<id>     override only the batch model for <provider>
//   --briefing-model-<provider>=<id>  override only the briefing model for <provider>
//
// Model overrides accept the user-facing IDs that getModel in utils/models.js
// resolves (e.g. 'claude-opus-5.6', 'gemini-helium', 'openrouter/z-ai/glm-5.4').
// The smoke script passes them through to the API routes.
//
// Examples:
//   # test only your own server (free; needs APARTURE_LLM_URL and APARTURE_LLM_MODELS)
//   node scripts/smoke-llm-routes.mjs --providers=own-server
//
//   # test only Anthropic with Sonnet (has adaptive thinking) instead of
//   # the default Haiku
//   node scripts/smoke-llm-routes.mjs --providers=anthropic --model-anthropic=claude-sonnet-5.6
//
//   # test a specific route on one provider with a specific model
//   node scripts/smoke-llm-routes.mjs --only=synthesize --providers=google --model-google=gemini-4-carbon
//
// Loads .env.local, calls each handler in-process with callModelMode: 'live',
// and reports PASS/FAIL, the tokens and the list-price cost per (route,
// provider). Uses minimum-viable payloads (1-2 papers, short text) to keep
// token cost trivial.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

// Dynamic imports of absolute paths fail on Windows Node (ERR_UNSUPPORTED_ESM_URL_SCHEME)
// — the ESM loader rejects Windows drive-letter paths like "c:/..." and requires
// file:// URLs. Helper to produce cross-platform import specifiers.
const importRoute = (relPath) => import(pathToFileURL(path.join(projectRoot, relPath)).href);

// ---- Load .env.local into process.env ----
const envPath = path.join(projectRoot, '.env.local');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (m && !process.env[m[1]]) {
      // Strip surrounding quotes if present
      let value = m[2];
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      process.env[m[1]] = value;
    }
  }
}

// NODE_ENV=test enables the _testPdfBase64 escape hatch in analyze-pdf.js so
// we don't actually download a PDF from arxiv (we still hit the LLM live).
process.env.NODE_ENV = 'test';

const password = process.env.ACCESS_PASSWORD;
if (!password) {
  console.error('ACCESS_PASSWORD missing in .env.local — aborting.');
  process.exit(1);
}

const SMALL_PDF_B64 = fs
  .readFileSync(path.join(projectRoot, 'tests/fixtures/pdf/figure.pdf'))
  .toString('base64');

// ---- Arg parsing ----
const args = Object.fromEntries(
  process.argv.slice(2).flatMap((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [[m[1], m[2]]] : [];
  })
);
const onlyRoutes = args.only ? new Set(args.only.split(',')) : null;
const onlyProviders = args.providers ? new Set(args.providers.split(',')) : null;

// ---- Provider table (with CLI model overrides applied) ----
// Default models are tuned for the smoke test's minimal-cost payloads. Users
// can override per-provider via --model-<provider>, or split batch vs briefing
// via --batch-model-<provider> / --briefing-model-<provider>.
function resolveModel(provider, role, defaultModel) {
  const roleKey = `${role}-model-${provider}`; // e.g. 'batch-model-anthropic'
  const bothKey = `model-${provider}`; // e.g. 'model-anthropic'
  return args[roleKey] ?? args[bothKey] ?? defaultModel;
}

const { listSetting } = await importRoute('lib/llm/ownServer.js');
const [ownModel] = listSetting(process.env.APARTURE_LLM_MODELS);
const ownServerModel = ownModel && `own-server/${ownModel}`;

const PROVIDERS = [
  {
    name: 'anthropic',
    envKey: 'CLAUDE_API_KEY',
    batchModel: resolveModel('anthropic', 'batch', 'claude-haiku-5.5'),
    briefingProvider: 'anthropic',
    briefingModel: resolveModel('anthropic', 'briefing', 'claude-haiku-5.5'),
  },
  {
    name: 'google',
    envKey: 'GOOGLE_AI_API_KEY',
    batchModel: resolveModel('google', 'batch', 'gemini-helium'),
    briefingProvider: 'google',
    briefingModel: resolveModel('google', 'briefing', 'gemini-helium'),
  },
  {
    name: 'openai',
    envKey: 'OPENAI_API_KEY',
    batchModel: resolveModel('openai', 'batch', 'gpt-6-luna'),
    briefingProvider: 'openai',
    briefingModel: resolveModel('openai', 'briefing', 'gpt-6-luna'),
  },
  {
    name: 'xai',
    envKey: 'XAI_API_KEY',
    batchModel: resolveModel('xai', 'batch', 'grok-4.3'),
    briefingProvider: 'xai',
    briefingModel: resolveModel('xai', 'briefing', 'grok-4.3'),
  },
  {
    name: 'openrouter',
    envKey: 'OPENROUTER_API_KEY',
    batchModel: resolveModel('openrouter', 'batch', 'openrouter/meta/muse-ember-1.1'),
    briefingProvider: 'openrouter',
    briefingModel: resolveModel('openrouter', 'briefing', 'openrouter/meta/muse-ember-1.1'),
  },
  {
    name: 'own-server',
    envKey: 'APARTURE_LLM_URL',
    batchModel: resolveModel('own-server', 'batch', ownServerModel),
    briefingProvider: 'own-server',
    briefingModel: resolveModel('own-server', 'briefing', ownServerModel),
  },
];

// ---- Mock req/res ----
function mockReqRes(body) {
  const state = { statusCode: 200, jsonBody: undefined };
  const res = {
    status(code) {
      state.statusCode = code;
      return this;
    },
    json(data) {
      state.jsonBody = data;
      return this;
    },
  };
  const req = { method: 'POST', body };
  return { req, res, state };
}

const results = [];
let totalCost = 0;

// Tokens and cost of the calls that a route reports in `usage`.
function describeUsage(usage = [], model) {
  const sum = (field) => usage.reduce((total, call) => total + (call[field] ?? 0), 0);
  const calls = usage.map((call) => ({ model, ...call }));
  const cost = computeActualCost({ briefing: calls }).total ?? 0;
  totalCost += cost;
  return `calls=${usage.length} in=${sum('tokensIn')} out=${sum('tokensOut')} cost=${cost.toFixed(4)}`;
}

async function runCase(routeName, providerName, handler, body, expectedCheck) {
  if (onlyRoutes && !onlyRoutes.has(routeName)) return;
  if (onlyProviders && !onlyProviders.has(providerName)) return;
  const label = `[${routeName}][${providerName}]`;
  const start = Date.now();
  try {
    const { req, res, state } = mockReqRes(body);
    await handler(req, res);
    const elapsed = Date.now() - start;
    const spent = describeUsage(state.jsonBody?.usage, body.model ?? body.briefingModel);
    if (state.statusCode !== 200) {
      console.log(
        `${label} FAIL ${spent} status=${state.statusCode} err=${JSON.stringify(state.jsonBody).slice(0, 200)}`
      );
      results.push({ routeName, providerName, ok: false, status: state.statusCode });
      return;
    }
    const extra = expectedCheck ? expectedCheck(state.jsonBody) : '';
    // Synthesis can pass after a failed first draft.
    const { repaired, salvaged } = state.jsonBody;
    const rescue = (repaired ? ' repaired' : '') + (salvaged ? ' salvaged' : '');
    console.log(`${label} PASS ${elapsed}ms ${extra}${rescue} ${spent}`);
    results.push({ routeName, providerName, ok: true, ms: elapsed });
  } catch (e) {
    console.log(`${label} THROW ${e.message?.slice(0, 200)}`);
    results.push({ routeName, providerName, ok: false, error: e.message });
  }
}

// ---- Dynamic imports (handlers) ----
const quickFilter = (await importRoute('pages/api/quick-filter.js')).default;
const scoreAbs = (await importRoute('pages/api/score-abstracts.js')).default;
const rescoreAbs = (await importRoute('pages/api/rescore-abstracts.js')).default;
const analyzePdf = (await importRoute('pages/api/analyze-pdf.js')).default;
const analyzePdfQuick = (await importRoute('pages/api/analyze-pdf-quick.js')).default;
const checkBriefing = (await importRoute('pages/api/check-briefing.js')).default;
const synthesize = (await importRoute('pages/api/synthesize.js')).default;
const suggestProfile = (await importRoute('pages/api/suggest-profile.js')).default;
const { computeActualCost } = await importRoute('lib/analyzer/costEstimate.js');

// ---- Shared fixtures ----
const TWO_PAPERS = [
  {
    id: '2504.01234',
    arxivId: '2504.01234',
    title: 'A minimal example paper on attention heads',
    abstract:
      'We present a short toy study of attention heads in small transformers. The method is simple.',
  },
  {
    id: '2504.02345',
    arxivId: '2504.02345',
    title: 'Sparse coding for interpretability',
    abstract:
      'We investigate sparse dictionary learning applied to transformer activations as an interpretability tool.',
  },
];
const PROFILE_TEXT = 'I study mechanistic interpretability of small transformers.';

// ---- Run all combinations ----
console.log('=== LLM route smoke test ===');
for (const p of PROVIDERS) {
  console.log(
    `  ${p.name}: batch=${p.batchModel} briefing=${p.briefingModel}` +
      (p.batchModel === p.briefingModel ? '' : ' (split)')
  );
}

for (const p of PROVIDERS) {
  if (!process.env[p.envKey]) {
    console.log(`[${p.name}] SKIP (${p.envKey} not set)`);
    continue;
  }
  if (!p.batchModel || !p.briefingModel) {
    console.log(`[${p.name}] SKIP (no model named in APARTURE_LLM_MODELS)`);
    continue;
  }
  const callModelMode = { mode: 'live' };

  await runCase(
    'quick-filter',
    p.name,
    quickFilter,
    {
      password,
      papers: TWO_PAPERS,
      scoringCriteria: PROFILE_TEXT,
      model: p.batchModel,
      callModelMode,
    },
    (b) => `verdicts=${b.verdicts?.length}`
  );

  await runCase(
    'score-abstracts',
    p.name,
    scoreAbs,
    {
      password,
      papers: TWO_PAPERS,
      scoringCriteria: PROFILE_TEXT,
      model: p.batchModel,
      callModelMode,
    },
    (b) => `scores=${b.scores?.length}`
  );

  await runCase(
    'rescore-abstracts',
    p.name,
    rescoreAbs,
    {
      password,
      papers: TWO_PAPERS.map((p, i) => ({
        ...p,
        initialScore: [7.0, 5.5][i],
        initialJustification: 'Initial score based on abstract alignment.',
      })),
      scoringCriteria: PROFILE_TEXT,
      model: p.batchModel,
      callModelMode,
    },
    (b) => `rescores=${b.rescores?.length}`
  );

  await runCase(
    'analyze-pdf',
    p.name,
    analyzePdf,
    {
      password,
      pdfUrl: 'https://arxiv.org/pdf/2504.00001',
      scoringCriteria: PROFILE_TEXT,
      originalScore: 7.5,
      model: p.batchModel,
      _testPdfBase64: SMALL_PDF_B64,
      callModelMode,
    },
    (b) => `score=${b.analysis?.updatedScore}`
  );

  await runCase(
    'analyze-pdf-quick',
    p.name,
    analyzePdfQuick,
    {
      password,
      paper: {
        arxivId: '2504.01234',
        title: 'A minimal example paper',
        authors: ['Smith', 'Jones'],
        abstract: 'Short abstract.',
        scoringJustification: 'Aligned with interpretability.',
      },
      fullReport: 'A brief full report summarizing the paper in a few lines.',
      provider: p.briefingProvider,
      model: p.briefingModel,
      callModelMode,
    },
    (b) => `len=${b.quickSummary?.length}`
  );

  await runCase(
    'synthesize',
    p.name,
    synthesize,
    {
      password,
      profile: PROFILE_TEXT,
      papers: TWO_PAPERS.map((tp) => ({
        arxivId: tp.arxivId,
        title: tp.title,
        score: 7.0,
        abstract: tp.abstract,
        fullReport: 'Brief full report.',
      })),
      provider: p.briefingProvider,
      model: p.briefingModel,
      callModelMode,
    },
    (b) => `themes=${b.briefing?.themes?.length}`
  );

  await runCase(
    'check-briefing',
    p.name,
    checkBriefing,
    {
      password,
      briefing: {
        executiveSummary: 'Two related interpretability papers.',
        themes: [
          {
            title: 'Interpretability',
            argument: 'Both papers analyze transformer internals.',
            paperIds: ['2504.01234', '2504.02345'],
          },
        ],
        papers: TWO_PAPERS.map((tp) => ({
          arxivId: tp.arxivId,
          title: tp.title,
          score: 7.0,
          onelinePitch: 'Short pitch.',
          whyMatters: 'Relevant to your interests.',
        })),
      },
      papers: TWO_PAPERS.map((tp) => ({
        arxivId: tp.arxivId,
        title: tp.title,
        abstract: tp.abstract,
        quickSummary: 'Quick summary.',
      })),
      provider: p.briefingProvider,
      model: p.briefingModel,
      callModelMode,
    },
    (b) => `verdict=${b.verdict}`
  );

  await runCase(
    'suggest-profile',
    p.name,
    suggestProfile,
    {
      password,
      currentProfile: PROFILE_TEXT,
      feedback: [
        {
          id: 'evt-1',
          type: 'general-comment',
          timestamp: new Date().toISOString(),
          content: 'I would also like papers on attention-head circuits specifically.',
        },
      ],
      briefings: {},
      guidance: '',
      briefingModel: p.briefingModel,
      provider: p.briefingProvider,
      callModelMode,
    },
    (b) => `changes=${b.changes?.length ?? 0}${b.noChangeReason ? ' noChange' : ''}`
  );
}

// ---- Summary ----
console.log('\n=== Summary ===');
const byRoute = {};
for (const r of results) {
  byRoute[r.routeName] ??= {};
  byRoute[r.routeName][r.providerName] = r.ok
    ? 'PASS'
    : `FAIL(${r.status ?? r.error?.slice(0, 40)})`;
}
for (const [route, byProv] of Object.entries(byRoute)) {
  console.log(
    `${route.padEnd(20)} ${Object.entries(byProv)
      .map(([p, s]) => `${p}:${s}`)
      .join('  ')}`
  );
}
const fails = results.filter((r) => !r.ok);
console.log(`\n${results.length - fails.length}/${results.length} passed, ${fails.length} failed`);
console.log(`Cost at list price: ${totalCost.toFixed(4)} USD`);
process.exit(fails.length > 0 ? 1 : 0);
