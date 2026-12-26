// Saves a JSON payload to a disk-persistence route with a short retry ladder,
// shared by the briefing and session saves.

const MAX_ATTEMPTS = 3;
const BASE_DELAY_MS = 500;
// A request that never settles would otherwise hold up the saves behind it.
const ATTEMPT_TIMEOUT_MS = 30_000;

// Client errors that cannot succeed on a retry with the same body, such as a
// body over the route's size limit. Network errors, 5xx, 408 and 429 can.
const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 413]);

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A failed response as text: its status, and the route's message if any. */
export async function describeFailedResponse(res) {
  const detail = (await res.json().catch(() => null))?.error;
  return detail ? `HTTP ${res.status}: ${detail}` : `HTTP ${res.status}`;
}

/**
 * Never throws, so a failed save cannot disrupt a run.
 *
 * @param {string} url
 * @param {object} body
 * @param {{ label: string, isStale?: () => boolean }} opts
 *   `label` starts the console warnings. `isStale` is asked before every
 *   attempt; true gives up without an error, because the payload is outdated.
 * @returns {Promise<{ saved: boolean, error: string | null }>}
 */
export async function postWithRetry(url, body, { label, isStale = () => false }) {
  const payload = JSON.stringify(body);
  let error = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (attempt > 1) await delay(BASE_DELAY_MS * (attempt - 1));
    if (isStale()) return { saved: false, error: null };
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error(`no answer within ${ATTEMPT_TIMEOUT_MS / 1000} seconds`)),
      ATTEMPT_TIMEOUT_MS
    );
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        signal: controller.signal,
      });
      if (res.ok) return { saved: true, error: null };
      error = await describeFailedResponse(res);
      if (NON_RETRYABLE_STATUSES.has(res.status)) {
        console.warn(`${label} failed with non-retryable ${error}`);
        break;
      }
    } catch (err) {
      error = err.message;
    } finally {
      clearTimeout(timer);
    }
    console.warn(`${label} failed (attempt ${attempt}/${MAX_ATTEMPTS}): ${error}`);
  }
  return { saved: false, error };
}
