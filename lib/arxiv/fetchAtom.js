// Driver for arXiv's legacy Atom /api/query endpoint. One subcategory per
// call. Used as the fallback path when OAI-PMH fails (or as the primary
// path when arxivIngestion === 'atom-only').
//
// Pure-ish: takes injectable fetch and sleep so tests can run without
// timers/network. Uses the global DOMParser (provided by jsdom in tests,
// by the browser in production).

import { parseAtomEntry } from './parseAtomEntry.js';
import { ArxivThrottledError, ArxivNetworkError, ArxivParseError } from './errors.js';
import {
  abortError,
  fetchSignalFor,
  isAbortError,
  throwIfAborted,
  untilAborted,
} from '../abort.js';

const MAX_RATE_LIMIT_RETRIES = 3;
const BASE_BACKOFF_MS = 5000;
const RETRY_AFTER_CAP_MS = 60_000;
const ATOM_MAX_RESULTS = 300;

// arXiv's API manual asks for [YYYYMMDDTTTT TO YYYYMMDDTTTT], to the minute
// in GMT. A bare date covers the whole day at either end.
function buildQuery(subcategory, from, until) {
  const compact = (stamp, time) =>
    (stamp.length === 10 ? `${stamp}${time}` : stamp).replace(/[-T:]/g, '');
  return `(cat:${subcategory}) AND submittedDate:[${compact(from, '0000')} TO ${compact(until, '2359')}]`;
}

/**
 * @param {Object} args
 * @param {string} args.subcategory
 * @param {string} args.from                  YYYY-MM-DD or YYYY-MM-DDTHH:MM, UTC
 * @param {string} args.until                 same forms, inclusive
 * @param {string} args.password
 * @param {AbortSignal | {aborted: boolean}} args.abortSignal   A real AbortSignal in
 *   production (so an in-flight fetch is canceled, matching legacy behavior); a duck
 *   `{aborted}` is acceptable for tests where fetchImpl is mocked.
 * @param {(msg: string) => void} [args.statusCallback]
 * @param {() => void} [args.onTruncated]     called in place of the warning when the
 *   result cap is hit, for a caller that will split the range
 * @param {typeof fetch} [args.fetchImpl]     defaults to global fetch
 * @param {(ms:number) => Promise<void>} [args.sleepImpl]  defaults to setTimeout
 * @returns {Promise<import('./types.js').Paper[]>}
 */
export async function fetchAtom({
  subcategory,
  from,
  until,
  password,
  abortSignal,
  statusCallback = () => {},
  onTruncated,
  fetchImpl = fetch,
  sleepImpl = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  const query = buildQuery(subcategory, from, until);

  // Pass abortSignal to fetch ONLY when it's a real AbortSignal; the duck-typed
  // {aborted: boolean} test stand-in is not assignable to RequestInit.signal and
  // would throw a runtime TypeError if forwarded (see fetchSignalFor).
  const fetchSignal = fetchSignalFor(abortSignal);

  let data;
  for (let attempt = 0; attempt <= MAX_RATE_LIMIT_RETRIES; attempt++) {
    throwIfAborted(abortSignal);

    let response;
    try {
      response = await fetchImpl('/api/fetch-arxiv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, maxResults: ATOM_MAX_RESULTS, password }),
        signal: fetchSignal,
      });
    } catch (err) {
      // A real AbortSignal abort surfaces here as DOMException(AbortError); preserve
      // the original "Operation aborted" Error so callers can recognize it uniformly.
      if (isAbortError(err) || abortSignal?.aborted) throw abortError();
      throw new ArxivNetworkError(`fetch-arxiv proxy unreachable: ${err.message}`, { cause: err });
    }

    if (response.status === 429) {
      const errorData = await response.json().catch(() => ({}));
      const upstreamStatus = errorData.upstreamStatus ?? 429;
      const retryAfterSec = Number(errorData.retryAfter) || null;
      if (attempt === MAX_RATE_LIMIT_RETRIES) {
        throw new ArxivThrottledError(
          `arXiv rate limit: exhausted ${MAX_RATE_LIMIT_RETRIES} retries`,
          { upstreamStatus, retryAfter: retryAfterSec }
        );
      }
      const baseMs = retryAfterSec ? retryAfterSec * 1000 : BASE_BACKOFF_MS * Math.pow(3, attempt);
      const backoffMs = Math.min(baseMs, RETRY_AFTER_CAP_MS);
      statusCallback(
        `${subcategory}: arXiv ${upstreamStatus}, waiting ${Math.round(backoffMs / 1000)}s (attempt ${attempt + 1}/${MAX_RATE_LIMIT_RETRIES})`
      );
      // Abort-aware: Stop must not wait out an (up to 60 s) backoff.
      await untilAborted(sleepImpl(backoffMs), abortSignal);
      continue;
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new ArxivNetworkError(errorData.error || `arXiv proxy HTTP ${response.status}`);
    }

    try {
      data = await response.json();
    } catch (err) {
      if (isAbortError(err) || abortSignal?.aborted) throw abortError();
      throw err;
    }
    break;
  }
  // Don't parse a response that landed in the same tick the run was stopped.
  throwIfAborted(abortSignal);

  let xmlDoc;
  try {
    const parser = new DOMParser();
    xmlDoc = parser.parseFromString(data.xml, 'text/xml');
  } catch (err) {
    throw new ArxivParseError(`Atom XML parse error: ${err.message}`);
  }

  const parseErrors = xmlDoc.getElementsByTagName('parsererror');
  if (parseErrors.length > 0) {
    throw new ArxivParseError('Atom XML parse error');
  }

  const errorElements = xmlDoc.getElementsByTagName('error');
  if (errorElements.length > 0) {
    throw new ArxivParseError(`arXiv API error: ${errorElements[0].textContent}`);
  }

  const entries = xmlDoc.getElementsByTagName('entry');
  // Single-shot request: hitting the maxResults ceiling means arXiv likely
  // had more matches that were silently dropped. Paging the Atom API without
  // sortBy is unsound (Atom hygiene rules forbid sortBy), so the caller
  // splits the date range, or the run reports what it could not get.
  if (entries.length >= ATOM_MAX_RESULTS) {
    if (onTruncated) onTruncated();
    else {
      statusCallback(
        `⚠ ${subcategory}: arXiv returned its maximum of ${ATOM_MAX_RESULTS} papers for ${from} to ${until}, so some may be missing`
      );
    }
  }
  const papers = [];
  for (const entry of entries) {
    if (abortSignal?.aborted) throw new Error('Operation aborted');
    try {
      const paper = parseAtomEntry(entry, subcategory);
      if (paper) papers.push(paper);
    } catch (err) {
      console.warn('parseAtomEntry threw:', err);
    }
  }
  return papers;
}
