import { parseRouteError } from './RateLimitError.js';
import { providerKeyForModel } from '../../utils/models.js';

/**
 * Sends one request to a model route and returns its reply. The route reports the
 * tokens of every billed call, also when it answers with an error.
 *
 * @param {string} url
 * @param {{model: string}} body
 * @param {Object} options
 * @param {(call: Object) => void} options.onUsage  told the tokens of each billed call
 */
export async function postToRoute(url, body, { onUsage }) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const record = (usage = []) => usage.forEach((call) => onUsage(call));
  if (!response.ok) {
    const error = await parseRouteError(response, providerKeyForModel(body.model)).catch((e) => e);
    record(error.usage);
    throw error;
  }
  const data = await response.json();
  record(data.usage);
  return data;
}
