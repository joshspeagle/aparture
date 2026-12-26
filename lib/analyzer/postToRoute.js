import { parseRouteError } from './RateLimitError.js';
import { providerKeyForModel } from '../../utils/models.js';

/**
 * Sends one request to a model route and returns its reply. Every billed call
 * of a pipeline stage passes through here, so its tokens are recorded here,
 * also when the route answers with an error.
 *
 * @param {string} url
 * @param {{model: string}} body
 * @param {Object} options
 * @param {string} options.stage   the stage that pays for the call
 * @param {(stage: string, model: string, call: Object) => void} options.onUsage
 *   told the tokens of each billed call
 * @param {AbortSignal} [options.signal]
 */
export async function postToRoute(url, body, { stage, onUsage, signal }) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: signal ?? undefined,
  });
  const record = (usage = []) => usage.forEach((call) => onUsage(stage, body.model, call));
  if (!response.ok) {
    const error = await parseRouteError(response, providerKeyForModel(body.model)).catch((e) => e);
    record(error.usage);
    throw error;
  }
  const data = await response.json();
  record(data.usage);
  return data;
}
