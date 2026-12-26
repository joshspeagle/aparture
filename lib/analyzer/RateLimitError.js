import { ContentRefusalError } from './ContentRefusalError.js';

// Client-side typed error for rate-limit (HTTP 429) and overloaded (503)
// responses from the LLM-backed API routes. Carries the provider's
// Retry-After hint (ms) so callWithRetries can sleep for the right
// duration AND signal the per-provider LLMRateLimitBarrier so concurrent
// workers pause too.

export class RateLimitError extends Error {
  constructor({ provider, status, retryAfterMs, message, details }) {
    super(message ?? `${provider}: rate limited (${status})`);
    this.name = 'RateLimitError';
    this.provider = provider;
    this.status = status;
    this.retryAfterMs = retryAfterMs ?? null;
    // The provider's own explanation, shown when the retries run out.
    this.details = details ?? null;
  }
}

// Client-side typed error for deterministic route failures: a bad or missing
// key (401/403), an unknown model or malformed request (400/404), an oversized
// request (413), or a 422 other than the two typed sentinels (CONTENT_REFUSAL here,
// PLAYWRIGHT_UNAVAILABLE_RECAPTCHA in analyzePDFs).
// Re-sending the identical request gets the identical answer, so
// callWithRetries (rateLimit.js) fails fast on `retryable === false` instead
// of spending maxRetries+1 attempts (with backoff) proving the point.
//
// `stopsStage` marks a failure that every later call to the same model would
// repeat (an exhausted quota, a refused key). AnalysisWorkerPool stops on it.
export class NonRetryableRouteError extends Error {
  constructor({ provider, status, code = null, stopsStage = false, message }) {
    super(message ?? `${provider} request failed (${status})`);
    this.name = 'NonRetryableRouteError';
    this.provider = provider;
    this.status = status;
    this.code = code;
    this.stopsStage = stopsStage;
    this.retryable = false;
  }
}

export const NON_RETRYABLE_STATUSES = new Set([400, 401, 402, 403, 404, 413, 422]);

// Causes named by the server (FAILURE_CODES in lib/llm/ProviderError.js, and two
// of /api/podcast-speech's own) that sending the same request again would
// repeat, or pay for again, whatever the status.
const NON_RETRYABLE_CODES = new Set([
  'QUOTA_EXHAUSTED',
  'ACCOUNT_REJECTED',
  'MODEL_TIMEOUT',
  'OUTPUT_TRUNCATED',
  'VALIDATION_FAILED',
  'SCRIPT_REPLACED',
  'NOT_SAVED',
]);
const STAGE_STOPPING_CODES = new Set(['QUOTA_EXHAUSTED', 'ACCOUNT_REJECTED']);

// 429 (rate limited), 503 (unavailable) and Anthropic's 529 (overloaded) all
// mean "back off and try again": typed as RateLimitError so the per-provider
// barrier pauses every sibling worker and Retry-After is honored.
export const RATE_LIMIT_STATUSES = new Set([429, 503, 529]);

export function isNonRetryableError(error) {
  return error?.retryable === false;
}

// Providers return their error as a JSON body ({error: {message}} for
// Anthropic, OpenAI and Google, {error: 'message'} for xAI), which routes
// forward verbatim as `details`. Surface the human message rather than the raw
// JSON blob.
function providerMessageFrom(details, provider) {
  if (typeof details !== 'string') return null;
  const trimmed = details.trim();
  if (!trimmed.startsWith('{')) return details;
  try {
    const parsed = JSON.parse(trimmed);
    // Speech servers built on FastAPI answer with `detail`.
    const inner =
      parsed?.error?.message ??
      parsed?.message ??
      parsed?.detail?.message ??
      parsed?.detail?.[0]?.msg ??
      parsed?.detail ??
      parsed?.error;
    if (typeof inner === 'string' && inner.trim()) return `${provider}: ${inner.trim()}`;
  } catch {
    // Not JSON after all — fall through to the raw string.
  }
  return details;
}

// Read a non-OK route response and throw a typed error. Used by every
// pipeline stage's `if (!response.ok)` branch so error surfacing is uniform.
//
// 422 + code CONTENT_REFUSAL → ContentRefusalError (a safety classifier
// declined; deterministic, so callers must skip rather than retry).
// A `code` in NON_RETRYABLE_CODES → NonRetryableRouteError. Checked before the
// status, because an exhausted quota and a rate limit are both 429.
// 429/503/529 → RateLimitError (carries provider + retryAfterMs from the
// route's structured body, populated by sendProviderErrorResponse upstream).
// 400/401/402/403/404/413/other 422 → NonRetryableRouteError (fail fast).
// All other statuses → plain Error (retried) with the route's `details`
// string — which contains the actual provider message ("google: invalid
// argument", "anthropic: prompt too long") instead of the bare "Failed to
// filter papers" from the legacy generic 500 catch.
//
// `usage` on the error holds the tokens of the calls that were billed anyway.
export async function parseRouteError(response, fallbackProvider) {
  let body = {};
  try {
    body = await response.json();
  } catch {
    // Non-JSON body — keep the empty object; status code below provides context.
  }
  throw Object.assign(routeError(response.status, body, fallbackProvider), { usage: body.usage });
}

function routeError(status, body, fallbackProvider) {
  const provider = body.provider ?? fallbackProvider ?? 'llm';

  // Content refusal: HTTP 422 + a code discriminator (the 422 status is
  // shared with PLAYWRIGHT_UNAVAILABLE_RECAPTCHA, so the code is what
  // distinguishes them). Typed separately from RateLimitError because the
  // handling is opposite: rate limits want a backoff-and-retry, refusals are
  // deterministic and must not be retried at all.
  if (status === 422 && body.code === 'CONTENT_REFUSAL') {
    return new ContentRefusalError({
      provider,
      model: body.model ?? null,
      category: body.category ?? null,
      raw: body.raw ?? null,
      details: body.details ?? null,
      message: body.error || `${provider} declined this request`,
    });
  }

  // Prefer details (the actual provider message) over the route's `error`
  // (which is a generic "Failed to filter papers" string for legacy callers).
  const message =
    providerMessageFrom(body.details, provider) ||
    body.error ||
    `${provider} request failed (${status})`;

  if (NON_RETRYABLE_CODES.has(body.code) || NON_RETRYABLE_STATUSES.has(status)) {
    return new NonRetryableRouteError({
      provider,
      status,
      code: body.code,
      // A 401 without a code is the route refusing the password or a missing key.
      stopsStage: STAGE_STOPPING_CODES.has(body.code) || status === 401,
      message,
    });
  }

  if (RATE_LIMIT_STATUSES.has(status)) {
    const retryAfterMs = body.retryAfterMs ?? null;
    const suffix = retryAfterMs
      ? `, retry in ${Math.max(1, Math.round(retryAfterMs / 1000))}s`
      : '';
    const what = status === 529 ? 'overloaded' : 'rate limited';
    return new RateLimitError({
      provider,
      status,
      retryAfterMs,
      message: `${provider}: ${what} (${status})${suffix}`,
      details: message,
    });
  }

  const err = new Error(message);
  err.status = status;
  err.code = body.code ?? null;
  return err;
}
