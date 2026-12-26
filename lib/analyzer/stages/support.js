// Module-level pure helpers shared by the pipeline stage modules.
// Extracted from lib/analyzer/pipeline.js as part of the stages/ split.

import { announcedOn } from '../../arxiv/coverage.js';
import { providerForModel } from '../../../utils/models.js';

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
