// Typed error thrown by lib/llm/callModel.js and the provider adapters when a
// model call produced no usable reply. Preserves HTTP status, the raw provider
// error body, and a parsed retryAfterMs (when the provider tells us how long
// to wait) end-to-end through the API route catch + client error handler — so
// users see "google: RESOURCE_EXHAUSTED" instead of the bare "Failed to filter
// papers", and so the rate-limit barrier can pause the whole worker pool
// for the right duration.
//
// `code` names a cause that the HTTP status alone does not. The client's
// parseRouteError decides from it whether to send the call again.
//
// Pattern: route's catch checks `error instanceof ProviderError`, returns
// `res.status(error.status).json({error, code, retryAfterMs, details, provider})`.

export const FAILURE_CODES = Object.freeze({
  // A daily quota, a spending limit or an empty balance. Waiting does not help.
  QUOTA_EXHAUSTED: 'QUOTA_EXHAUSTED',
  // The key or the model was refused, or the user's own model server or speech service is not
  // running, so every further call would fail.
  ACCOUNT_REJECTED: 'ACCOUNT_REJECTED',
  // No reply within callModel's time limit.
  MODEL_TIMEOUT: 'MODEL_TIMEOUT',
  // The reply reached the output limit. The same request would reach it again.
  OUTPUT_TRUNCATED: 'OUTPUT_TRUNCATED',
  // A complete reply that is empty or does not parse. Worth asking once more.
  UNUSABLE_REPLY: 'UNUSABLE_REPLY',
  // A route's own corrective call has already been spent on the reply.
  VALIDATION_FAILED: 'VALIDATION_FAILED',
});

export class ProviderError extends Error {
  constructor({ provider, status, code, providerErrorBody, retryAfterMs, message }) {
    super(message ?? `${provider} request failed (${status})`);
    this.name = 'ProviderError';
    this.provider = provider;
    this.status = status;
    this.code = code ?? null;
    this.providerErrorBody = providerErrorBody;
    this.retryAfterMs = retryAfterMs ?? null;
  }
}

/** A reply that stopped at a token limit. `where` completes "was cut off …". */
export function truncatedReply(provider, where, tokensOut) {
  return new ProviderError({
    provider,
    status: 502,
    code: FAILURE_CODES.OUTPUT_TRUNCATED,
    message: `${provider}: the reply was cut off ${where} after ${tokensOut} output tokens and was discarded`,
  });
}

export function unusableReply(provider, message) {
  return new ProviderError({
    provider,
    status: 502,
    code: FAILURE_CODES.UNUSABLE_REPLY,
    message,
  });
}

/** Parse the text of a structured reply, naming the provider when it is not JSON. */
export function parseStructuredText(provider, label, text) {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw unusableReply(provider, `failed to parse ${label} as JSON: ${err.message}`);
  }
}

// The client's retries wait at most about this long in total, so a longer
// Retry-After cannot be waited out within a run.
const LONGEST_WAIT_MS = 5 * 60_000;

// Refused for every request with this key and model.
const ACCOUNT_STATUSES = new Set([401, 402, 403, 404]);

/**
 * Tells failures that hold for the rest of a run from passing ones.
 *
 * A per-minute rate limit and an exhausted quota both answer HTTP 429:
 *   - OpenAI marks an empty balance with `error.code: "insufficient_quota"`.
 *   - Google lists the quota under a QuotaFailure detail, and daily quotas have
 *     "PerDay" in their quotaId. Its RetryInfo is short in either case.
 *   - Anthropic marks a monthly spend limit with
 *     `error.details.error_code: "enforced_spend_limit_reached"`.
 *   - xAI sends its error as a plain string, and an empty balance as a 403 or 429.
 *
 * @returns {string | null} one of FAILURE_CODES, or null
 */
export function classifyProviderFailure({ status, rawText, retryAfterMs }) {
  let error = null;
  try {
    error = JSON.parse(rawText)?.error;
  } catch {
    // Not JSON: the status decides.
  }
  if (typeof error === 'string') return classifyXaiFailure(status, error, retryAfterMs);
  const details = Array.isArray(error?.details) ? error.details : [];
  if (status === 429) {
    const exhausted =
      retryAfterMs > LONGEST_WAIT_MS ||
      error?.code === 'insufficient_quota' ||
      error?.type === 'insufficient_quota' ||
      error?.details?.error_code === 'enforced_spend_limit_reached' ||
      details.some((d) => d?.violations?.some?.((v) => /PerDay/.test(v?.quotaId ?? '')));
    return exhausted ? FAILURE_CODES.QUOTA_EXHAUSTED : null;
  }
  // Google answers an invalid key with a 400.
  const invalidKey = details.some((d) => d?.reason === 'API_KEY_INVALID');
  return ACCOUNT_STATUSES.has(status) || invalidKey ? FAILURE_CODES.ACCOUNT_REJECTED : null;
}

// xAI's HTTP codes do not separate these cases, so the message decides (wording
// from public bug reports). A 403 that names no key, team or access may be a
// declined prompt, which the next paper would not repeat, so it does not stop
// the stage. A declined prompt can end in "Team: …, API key ID: …".
function classifyXaiFailure(status, message, retryAfterMs) {
  if (/used all available credits|spending limit|have any credits/i.test(message)) {
    return FAILURE_CODES.QUOTA_EXHAUSTED;
  }
  if (status === 429 && retryAfterMs > LONGEST_WAIT_MS) return FAILURE_CODES.QUOTA_EXHAUSTED;
  const wording = {
    400: /incorrect api key/i,
    403: /\bapi key\b(?! id)|\bteam\b(?!:)|\baccess\b|\bpermission\b/i,
  }[status];
  const refused = wording ? wording.test(message) : ACCOUNT_STATUSES.has(status);
  return refused ? FAILURE_CODES.ACCOUNT_REJECTED : null;
}

// Route-helper: returns true if the error was a ProviderError and was
// translated into an HTTP response. Callers fall through to their generic
// 500 catch when this returns false. `extra` holds further fields for the body.
export function sendProviderErrorResponse(res, error, extra = {}) {
  if (!(error instanceof ProviderError)) return false;
  res.status(error.status).json({
    error: error.message,
    ...(error.code ? { code: error.code } : {}),
    retryAfterMs: error.retryAfterMs ?? null,
    details: error.providerErrorBody ?? error.message,
    provider: error.provider,
    ...extra,
  });
  return true;
}
