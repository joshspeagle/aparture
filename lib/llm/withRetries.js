// Server-only.

import { RATE_LIMIT_STATUSES } from '../analyzer/RateLimitError.js';
import { sleep as defaultSleep } from '../analyzer/rateLimit.js';
import { ProviderError } from './ProviderError.js';

// Providers limit requests or tokens a minute, so a call waits out a short
// limit. A longer one, such as a daily quota, goes back to the reader.
const MAX_ATTEMPTS = 4;
const MAX_WAIT_MS = 65_000;

/** Run `call` again after a rate limit or an outage that is likely to pass. */
export async function withRetries(call, sleep = defaultSleep) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (err) {
      const wait = err.retryAfterMs ?? 5_000 * 2 ** attempt;
      const retry =
        err instanceof ProviderError &&
        (err.status === 500 || RATE_LIMIT_STATUSES.has(err.status)) &&
        attempt < MAX_ATTEMPTS &&
        wait <= MAX_WAIT_MS;
      if (!retry) throw err;
      await sleep(wait);
    }
  }
}
