// Module-level pure helpers shared by the pipeline stage modules.
// Extracted from lib/analyzer/pipeline.js as part of the stages/ split.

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
