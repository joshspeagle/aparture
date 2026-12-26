// Typed errors thrown by the arxiv ingestion drivers. The orchestrator
// (lib/arxiv/ingest.js) inspects error type to decide whether to trip the
// per-run circuit breaker. See spec §6.1.

export class ArxivThrottledError extends Error {
  constructor(message, { upstreamStatus, retryAfter } = {}) {
    super(message);
    this.name = 'ArxivThrottledError';
    this.upstreamStatus = upstreamStatus ?? null;
    this.retryAfter = retryAfter ?? null;
  }
}

// The proxy routes answer 429 for a rate limit, a server error and a missing
// answer alike, and name the real cause in `upstreamStatus`.
const NO_ANSWER = 504;

/** The proxy routes' answer to a request for arXiv that threw. */
export function proxyFailure(err) {
  // fetch() wraps a failed connection in an error that has a `cause`. Without
  // one the request itself was wrong, and a retry would fail the same way.
  return err.name === 'TimeoutError' || err.cause
    ? { status: 429, body: { error: err.message, upstreamStatus: NO_ANSWER, retryAfter: null } }
    : { status: 500, body: { error: `The request to arXiv failed: ${err.message}` } };
}

/**
 * How often a driver repeats a request that the proxy answered with 429. A
 * missing answer already took up to a minute. An optional request must not
 * hold up a finished harvest.
 */
export function retriesFor(upstreamStatus, optional) {
  if (upstreamStatus === NO_ANSWER) return optional ? 0 : 1;
  return optional ? 1 : 3;
}

export function upstreamFailure(service, upstreamStatus, retries) {
  const what =
    { 429: 'rate limit', [NO_ANSWER]: 'did not answer' }[upstreamStatus] ??
    `error ${upstreamStatus}`;
  const after = retries ? `: exhausted ${retries} ${retries === 1 ? 'retry' : 'retries'}` : '';
  return `${service} ${what}${after}`;
}

export class ArxivNetworkError extends Error {
  constructor(message, { cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'ArxivNetworkError';
  }
}

export class ArxivParseError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ArxivParseError';
  }
}

export class ArxivUnknownCategoryError extends Error {
  constructor(subcategory) {
    super(`Unknown arxiv category: ${subcategory} — add it to lib/arxiv/sets.js`);
    this.name = 'ArxivUnknownCategoryError';
    this.subcategory = subcategory;
  }
}
