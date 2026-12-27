import { ContentRefusalError } from './ContentRefusalError.js';

// Typed error for rate-limit (HTTP 429), overloaded (503, and 529 for
// Anthropic) responses from the model routes. Carries the provider's
// Retry-After hint (ms), which callWithRetries passes on to the provider's
// LLMRateLimitBarrier.

export class RateLimitError extends Error {
  constructor({ provider, status, retryAfterMs, message }) {
    super(message ?? `${provider}: rate limited (${status})`);
    this.name = 'RateLimitError';
    this.provider = provider;
    this.status = status;
    this.retryAfterMs = retryAfterMs ?? null;
  }
}

// Typed error for deterministic route failures: a bad or missing key (401/403),
// an unknown model or malformed request (400/404), an oversized request (413), or
// a 422 other than CONTENT_REFUSAL.
// Re-sending the identical request gets the identical answer, so
// callWithRetries (rateLimit.js) fails fast on `retryable === false` instead
// of spending maxRetries+1 attempts (with backoff) proving the point.
export class NonRetryableRouteError extends Error {
  constructor({ provider, status, code = null, message }) {
    super(message ?? `${provider} request failed (${status})`);
    this.name = 'NonRetryableRouteError';
    this.provider = provider;
    this.status = status;
    this.code = code;
    this.retryable = false;
  }
}

const NON_RETRYABLE_STATUSES = new Set([400, 401, 402, 403, 404, 413, 422]);

// Causes named by the server (FAILURE_CODES in lib/llm/ProviderError.js, and two
// of /api/podcast-speech's own) that sending the same request again would
// repeat, or pay for again, whatever the status.
const NON_RETRYABLE_CODES = new Set([
  'QUOTA_EXHAUSTED',
  'ACCOUNT_REJECTED',
  'MODEL_TIMEOUT',
  'OUTPUT_TRUNCATED',
  'SCRIPT_REPLACED',
  'NOT_SAVED',
]);

// 429 (rate limited), 503 (unavailable) and Anthropic's 529 (overloaded) all
// mean "back off and try again": typed as RateLimitError so the per-provider
// barrier pauses every sibling worker and Retry-After is honored.
const RATE_LIMIT_STATUSES = new Set([429, 503, 529]);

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

// Read a non-OK route response and throw a typed error.
//
// 422 + code CONTENT_REFUSAL → ContentRefusalError (a safety classifier
// declined; deterministic, so callers must skip rather than retry).
// A `code` in NON_RETRYABLE_CODES → NonRetryableRouteError. Checked before the
// status, because an exhausted quota and a rate limit are both 429.
// 429/503/529 → RateLimitError (with provider + retryAfterMs from the body that
// sendProviderErrorResponse wrote).
// 400/401/402/403/404/413/other 422 → NonRetryableRouteError (fail fast).
// All other statuses → plain Error (retried) with the route's `details`
// string — which contains the actual provider message ("google: invalid
// argument", "anthropic: prompt too long").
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

  // Typed separately from RateLimitError because the handling is opposite: rate
  // limits want a backoff-and-retry, refusals are deterministic and must not be
  // retried at all.
  if (status === 422 && body.code === 'CONTENT_REFUSAL') {
    return new ContentRefusalError({
      provider,
      message: body.error || `${provider} declined this request`,
    });
  }

  // Prefer details (the actual provider message) over the route's `error`, which
  // can be general.
  const message =
    providerMessageFrom(body.details, provider) ||
    body.error ||
    `${provider} request failed (${status})`;

  if (NON_RETRYABLE_CODES.has(body.code) || NON_RETRYABLE_STATUSES.has(status)) {
    return new NonRetryableRouteError({
      provider,
      status,
      code: body.code,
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
    });
  }

  const err = new Error(message);
  err.status = status;
  err.code = body.code ?? null;
  return err;
}
