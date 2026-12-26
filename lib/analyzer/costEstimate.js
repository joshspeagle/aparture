// Per-stage LLM cost estimation.
//
// Two jobs, one pricing source:
//   1. Projected spend BEFORE a stage runs (the review gates) — computed from
//      the average token constants below × paper count × registry pricing.
//   2. Actual spend AFTER a run — computed from the per-stage token usage the
//      API routes return (accumulated in the store's costTracking slice) ×
//      registry pricing. A call that reports its own cost, as OpenRouter's do,
//      counts at that cost.
//
// Pricing comes from MODEL_REGISTRY in utils/models.js (USD per million
// tokens, snapshot-dated), through effectivePricing so a published promo
// price applies until its end date. A model with missing or null pricing
// makes the affected stage's cost null — callers hide the estimate rather
// than showing a guess.

import { effectivePricing, getModel } from '../../utils/models.js';

// ---------------------------------------------------------------------------
// Average token constants (per paper unless noted).
//
// These are rough planning numbers, NOT measurements. They exist so a gate
// can say "about $0.40" instead of nothing; real usage varies with profile
// length, abstract length, batch size, and how verbose the model is. Each
// constant is derived by reading the actual prompt templates (prompts/
// rubric-*.md, synthesis.md, check-briefing.md, analyze-pdf-quick.md) and
// assuming typical arXiv content sizes (~1.5 kB abstracts, 10–25 page PDFs).
// Rule of thumb used throughout: 1 token ≈ 4 characters of English prose.
// ---------------------------------------------------------------------------

// Stage 2 filter: rubric-filter.md (~2.1 kB ≈ 520 tok) + profile (~500 tok)
// amortized over the default batch of 10 → ~100 tok/paper, plus title +
// abstract (~400 tok). Output is a verdict + one-sentence summary + short
// justification per paper.
export const FILTER_TOKENS_PER_PAPER = { input: 500, output: 100 };

// Stage 3 scoring: rubric-scoring.md (~3 kB ≈ 760 tok) + profile amortized
// over the default batch of 3 → ~400 tok/paper, plus abstract (~400 tok).
// Output is a 0–10 score + a paragraph of justification.
export const SCORING_TOKENS_PER_PAPER = { input: 800, output: 200 };

// Stage 3.5 rescoring: rubric-rescoring.md (~2.5 kB ≈ 620 tok) + profile
// amortized over the default batch of 5 → ~250 tok/paper, plus abstract +
// the initial score and justification being re-judged (~450 tok). Output is
// an adjusted score + reason + confidence.
export const POST_PROCESSING_TOKENS_PER_PAPER = { input: 700, output: 120 };

// Quick summaries (briefing grounding corpus): analyze-pdf-quick.md template
// (~350 tok) + the composed full report from deep analysis (summary, key
// findings, methodology, limitations ≈ 1,200–1,500 tok) + abstract. Output
// is a one-paragraph compression.
export const QUICK_SUMMARY_TOKENS_PER_PAPER = { input: 2000, output: 300 };

// Stage 4 PDF analysis: rubric-pdf.md (~900 tok) + profile, dwarfed by the
// PDF itself — providers bill PDF pages as text + page images, so a typical
// 10–25 page arXiv paper lands around 15k–45k input tokens. Output is the
// six-field structured analysis.
export const PDF_TOKENS_PER_PAPER = { input: 30000, output: 1500 };

// Stage 5 briefing (per run, scales with paper count). Covers the synthesis
// call AND the hallucination-audit call on the same model: each paper's
// corpus entry (abstract + full report + quick summary ≈ 2,500 tok) is read
// twice — once by synthesis.md, once by check-briefing.md — hence 5,000
// input tok/paper. The base covers both templates + profile + the finished
// briefing being re-read by the audit. Output is the briefing itself
// (~5–6k tok) + the audit verdict, with paper cards adding a little per paper.
export const BRIEFING_TOKENS = {
  inputBase: 8000,
  inputPerPaper: 5000,
  outputBase: 7000,
  outputPerPaper: 150,
};

// Uniform {inputBase, inputPerPaper, outputBase, outputPerPaper} view of the
// constants above, keyed by stage id. Stage ids match the costTracking slice.
export const STAGE_TOKENS = {
  filter: {
    inputBase: 0,
    inputPerPaper: FILTER_TOKENS_PER_PAPER.input,
    outputBase: 0,
    outputPerPaper: FILTER_TOKENS_PER_PAPER.output,
  },
  scoring: {
    inputBase: 0,
    inputPerPaper: SCORING_TOKENS_PER_PAPER.input,
    outputBase: 0,
    outputPerPaper: SCORING_TOKENS_PER_PAPER.output,
  },
  postProcessing: {
    inputBase: 0,
    inputPerPaper: POST_PROCESSING_TOKENS_PER_PAPER.input,
    outputBase: 0,
    outputPerPaper: POST_PROCESSING_TOKENS_PER_PAPER.output,
  },
  pdf: {
    inputBase: 0,
    inputPerPaper: PDF_TOKENS_PER_PAPER.input,
    outputBase: 0,
    outputPerPaper: PDF_TOKENS_PER_PAPER.output,
  },
  quickSummary: {
    inputBase: 0,
    inputPerPaper: QUICK_SUMMARY_TOKENS_PER_PAPER.input,
    outputBase: 0,
    outputPerPaper: QUICK_SUMMARY_TOKENS_PER_PAPER.output,
  },
  briefing: BRIEFING_TOKENS,
};

// Display labels for the per-stage breakdown. Pipeline order.
export const STAGE_LABELS = {
  filter: 'Filter',
  scoring: 'Scoring',
  postProcessing: 'Post-processing',
  pdf: 'PDF analysis',
  quickSummary: 'Quick summaries',
  briefing: 'Briefing',
};

const STAGE_ORDER = ['filter', 'scoring', 'postProcessing', 'pdf', 'quickSummary', 'briefing'];

// Anthropic counts cache tokens apart from input tokens. This is the price of a
// write to the five-minute cache, as a share of the input price. The price of a
// read differs between models and is in the registry.
const ANTHROPIC_CACHE_WRITE = 1.25;

const TOKEN_FIELDS = ['tokensIn', 'tokensOut', 'cacheReadTok', 'cacheCreateTok'];

// Price of one call in USD, or null when the model is unknown or its price was
// not verifiable at snapshot time (never guess). `cost` is what the provider says
// it charged, where it says so.
export function callCost(
  modelId,
  { tokensIn = 0, tokensOut = 0, cacheReadTok = 0, cacheCreateTok = 0, cost }
) {
  if (Number.isFinite(cost)) return cost;
  const entry = getModel(modelId);
  const prices = effectivePricing(entry, new Date());
  if (!prices) return null;
  // OpenAI and xAI include cached tokens in the input count and bill them at a
  // discount that is not modelled here.
  const [read, write] = entry.provider === 'Anthropic' ? [cacheReadTok, cacheCreateTok] : [0, 0];
  const { longPrompt } = entry;
  const factor = tokensIn + read + write > longPrompt?.above ? longPrompt.factor : 1;
  const usd =
    (tokensIn + write * ANTHROPIC_CACHE_WRITE) * prices.inputPerMTok +
    read * (entry.cachedInputPerMTok ?? 0) +
    tokensOut * prices.outputPerMTok;
  return (factor * usd) / 1e6;
}

/**
 * Projected cost of one stage over `paperCount` papers on `modelId`.
 *
 * @returns {{stage: string, model: string, papers: number, cost: number|null}}
 *   `cost` is null when the stage is unknown or the model has no registry
 *   pricing — callers should hide the estimate, never render "$null".
 */
export function estimateStageCost({ stage, paperCount, modelId }) {
  const rates = STAGE_TOKENS[stage];
  const papers = Number.isFinite(paperCount) && paperCount > 0 ? paperCount : 0;
  if (!rates || papers === 0) {
    return { stage, model: modelId, papers, cost: null };
  }
  const tokensIn = rates.inputBase + rates.inputPerPaper * papers;
  const tokensOut = rates.outputBase + rates.outputPerPaper * papers;
  // The price can depend on the size of one call's prompt. The briefing stage
  // makes two calls, the synthesis and its audit. The others make one for each
  // paper or small batch.
  const calls = stage === 'briefing' ? 2 : papers;
  const each = callCost(modelId, { tokensIn: tokensIn / calls, tokensOut: tokensOut / calls });
  return { stage, model: modelId, papers, cost: each === null ? null : each * calls };
}

// Stage id -> the config model slot that drives it. Post-processing uses
// config.postProcessingModel (falling back to config.scoringModel for legacy
// configs); quick summaries and the briefing fall back the same way
// briefingClient.js resolves them.
function modelForStage(stage, config = {}) {
  const briefingModel = config.briefingModel ?? config.pdfModel;
  switch (stage) {
    case 'filter':
      return config.filterModel;
    case 'scoring':
      return config.scoringModel;
    case 'postProcessing':
      return config.postProcessingModel ?? config.scoringModel;
    case 'pdf':
      return config.pdfModel;
    case 'quickSummary':
      return config.quickSummaryModel ?? briefingModel;
    case 'briefing':
      return briefingModel;
    default:
      return undefined;
  }
}

/**
 * Projected cost of a set of stages, each over its own paper count, using
 * the config's per-stage model slots.
 *
 * @param {{counts: Object<string, number>, config: Object}} args
 *   `counts` maps stage ids to paper counts; stages absent or ≤ 0 are skipped.
 * @returns {{total: number|null, byStage: Array, hasUnknownPricing: boolean}}
 *   `total` sums the stages with known pricing; it is null when no included
 *   stage could be priced. A null-priced stage sets `hasUnknownPricing`.
 */
export function estimateRunCost({ counts = {}, config = {} }) {
  const byStage = [];
  let total = null;
  let hasUnknownPricing = false;
  for (const stage of STAGE_ORDER) {
    const papers = counts[stage];
    if (!Number.isFinite(papers) || papers <= 0) continue;
    const entry = estimateStageCost({
      stage,
      paperCount: papers,
      modelId: modelForStage(stage, config),
    });
    byStage.push(entry);
    if (entry.cost === null) {
      hasUnknownPricing = true;
    } else {
      total = (total ?? 0) + entry.cost;
    }
  }
  return { total, byStage, hasUnknownPricing };
}

/**
 * Actual cost from the token usage of a run's calls (the store's
 * costTracking.byStage), priced at render time from the registry.
 *
 * @param {Object<string, Array<{model: string, tokensIn: number, tokensOut: number,
 *                               cacheReadTok?: number, cacheCreateTok?: number}>>} byStage
 *   one entry per billed call
 * @returns {{total: number|null,
 *            byStage: Array<{stage: string, cost: number|null}>,
 *            hasUnknownPricing: boolean, hasUsage: boolean}}
 *   A stage's cost leaves out calls without a known price, and is null when it
 *   has no other.
 */
export function computeActualCost(byStage = {}) {
  const sumKnown = (costs) => {
    const known = costs.filter((cost) => cost !== null);
    return known.length > 0 ? known.reduce((a, b) => a + b, 0) : null;
  };
  let hasUnknownPricing = false;
  let hasReportedCost = false;
  const rows = [];
  for (const stage of STAGE_ORDER) {
    const calls = (byStage[stage] ?? []).filter((call) => TOKEN_FIELDS.some((f) => call[f] > 0));
    if (calls.length === 0) continue;
    const costs = calls.map((call) => callCost(call.model, call));
    if (costs.includes(null)) hasUnknownPricing = true;
    if (calls.some((call) => Number.isFinite(call.cost))) hasReportedCost = true;
    rows.push({ stage, cost: sumKnown(costs) });
  }
  return {
    total: sumKnown(rows.map((row) => row.cost)),
    byStage: rows,
    hasUnknownPricing,
    hasReportedCost,
    hasUsage: rows.length > 0,
  };
}

/**
 * Format a USD amount at cents precision ("$0.03", "$1.87"). Positive
 * amounts that would round to $0.00 render as "< $0.01" so a real (tiny)
 * cost never reads as free. Non-finite input returns ''.
 */
export function formatUsd(x) {
  if (!Number.isFinite(x)) return '';
  if (x > 0 && x < 0.005) return '< $0.01';
  return `$${x.toFixed(2)}`;
}
