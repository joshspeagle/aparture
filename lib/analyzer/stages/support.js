// Module-level pure helpers shared by the pipeline stage modules.
// Extracted from lib/analyzer/pipeline.js as part of the stages/ split.

import { announcedOn } from '../../arxiv/coverage.js';
import { providerForModel } from '../../../utils/models.js';

// Pre-flight free-tier RPM warning. Aparture's default Google Flash-Lite
// slot is on the free 60 RPM cap; with concurrency × estimated batches/sec
// > 60, users see cascading 429s. The barrier auto-recovers but the run
// is much slower, so warn proactively.
export function warnIfFreeTierLikelyToThrottle({
  provider,
  model,
  concurrency,
  totalBatches,
  addStatus,
  stageLabel,
}) {
  if (provider !== 'google') return;
  if (typeof model !== 'string' || !model.includes('flash-lite')) return;
  // Conservative: assume ~2s per Flash-Lite call. concurrency=3 → 90 RPM.
  const estimatedRPM = concurrency * 30;
  if (estimatedRPM <= 60) return;
  if (totalBatches < 20) return; // small runs won't sustain the rate long enough
  addStatus(
    `Warning: ${stageLabel} may exceed Gemini free-tier 60 RPM (concurrency=${concurrency}, ` +
      `~${estimatedRPM} req/min estimated). The pipeline pauses and retries on rate limits, which slows the run.`
  );
}

// Barrier/provider key for a configured model id. Must land on the SAME key
// the 429 handler signals: makeRobustAPICall's parseRouteError reads
// `body.provider` from the route, and the routes resolve an unregistered
// model id with `MODEL_REGISTRY[id]?.provider ?? 'Google'`. Mirror that
// exact fallback here — a prefix-inference (claude→anthropic etc.) would
// acquire a barrier the routes never signal, so no sibling would ever pause.
export function providerKeyForModel(modelId) {
  return (providerForModel(modelId) ?? 'google').toLowerCase();
}

/** The provider's own explanation of a failure, where one came with it. */
export const failureReason = (error) => error.details ?? error.message;

/**
 * The run's coverage, moved back to the first announcement among `papers`.
 * They were never judged, and the next run continues from this date, so they
 * come back then. Papers already seen are dropped again by the dedupe pass.
 * Fill-up papers predate the window and do not count (see coverageOf).
 */
export function coverageWithout(papers, coverage) {
  if (!coverage?.through) return coverage;
  const dates = papers.map(announcedOn).filter((date) => date >= coverage.from);
  return { ...coverage, through: [coverage.through, ...dates].sort()[0] };
}
