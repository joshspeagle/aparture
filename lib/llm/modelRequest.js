// What every model route does around its provider calls. It reports the tokens
// of every billed call on every reply, failures included, because the cost of a
// run or an episode is counted from them. It starts no work for a client that has
// disconnected (Stop, or a closed tab), because nobody would read the result.

import { callModel as callProvider } from './callModel.js';
import { sendProviderErrorResponse } from './ProviderError.js';
import { sendRefusalErrorResponse } from './RefusalError.js';

// `cost` is there when the provider says what it charged.
const billedTokens = ({
  tokensIn = 0,
  tokensOut = 0,
  cacheReadTok = 0,
  cacheCreateTok = 0,
  cost,
}) => ({
  tokensIn,
  tokensOut,
  cacheReadTok,
  cacheCreateTok,
  ...(cost === undefined ? {} : { cost }),
});

/**
 * `signal` aborts when the client disconnects. Pass it to a wait, or call its
 * throwIfAborted() right before a step that costs something. `callModel` does
 * both for the provider call.
 *
 * `send` replies with `usage`, which holds one entry per billed call. A price
 * can depend on the size of a single prompt, so the entries are not summed.
 *
 * @param {import('node:http').ServerResponse} res
 */
export function openModelRequest(res) {
  const usage = [];
  const client = new AbortController();
  const { signal } = client;
  const onClose = () => {
    // A connection also closes after a reply that was sent in full.
    if (!res.writableEnded) client.abort(new Error('the client has disconnected'));
  };
  if (res.destroyed) onClose();
  else res.on?.('close', onClose);

  const callModel = async (input, options) => {
    signal.throwIfAborted();
    try {
      const result = await callProvider(input, { ...options, signal });
      usage.push(billedTokens(result));
      return result;
    } catch (err) {
      if (err.usage) usage.push(billedTokens(err.usage));
      throw err;
    }
  };

  const send = (status, body) => res.status(status).json({ ...body, usage });

  const fail = (error, message) => {
    if (!signal.aborted) console.error(`${message}:`, error);
    if (sendRefusalErrorResponse(res, error, { usage })) return;
    if (sendProviderErrorResponse(res, error, { usage })) return;
    send(500, { error: message, details: String(error?.message ?? error) });
  };

  return { signal, callModel, send, fail };
}
