// OAI-PMH ListRecords driver. Hits /api/harvest-arxiv, follows resumption
// tokens, retries on 429/5xx, and surfaces typed errors.

import { parseOaiRecord } from './parseOaiRecord.js';
import {
  ArxivThrottledError,
  ArxivNetworkError,
  ArxivParseError,
  retriesFor,
  upstreamFailure,
} from './errors.js';
import { arxivSpacingMs as defaultSpacingMs } from './spacing.js';
import {
  abortError,
  fetchSignalFor,
  isAbortError,
  throwIfAborted,
  untilAborted,
} from '../abort.js';

const BASE_BACKOFF_MS = 5000;
const RETRY_AFTER_CAP_MS = 60_000;
const TOKEN_RETRY_COUNT = 1;

async function fetchPageWithRetry({
  body,
  fetchImpl,
  sleepImpl,
  abortSignal,
  statusCallback,
  setLabel,
  optional,
}) {
  // The signal is forwarded to the proxy fetch so Stop cancels a page that
  // arXiv is slow to serve (common under throttling) instead of letting the
  // stopped run wait it out and then carry on.
  const fetchSignal = fetchSignalFor(abortSignal);
  for (let attempt = 0; ; attempt++) {
    throwIfAborted(abortSignal);

    let response;
    try {
      response = await fetchImpl('/api/harvest-arxiv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: fetchSignal,
      });
    } catch (err) {
      if (isAbortError(err) || abortSignal?.aborted) throw abortError();
      throw new ArxivNetworkError(`harvest-arxiv proxy unreachable: ${err.message}`, {
        cause: err,
      });
    }

    if (response.status === 429) {
      const data = await response.json().catch(() => ({}));
      const upstream = data.upstreamStatus ?? 429;
      const retryAfterSec = Number(data.retryAfter) || null;
      const retries = retriesFor(upstream, optional);
      if (attempt >= retries) {
        throw new ArxivThrottledError(upstreamFailure('arXiv OAI-PMH', upstream, attempt), {
          upstreamStatus: upstream,
          retryAfter: retryAfterSec,
        });
      }
      const baseMs = retryAfterSec ? retryAfterSec * 1000 : BASE_BACKOFF_MS * Math.pow(3, attempt);
      const backoffMs = Math.min(baseMs, RETRY_AFTER_CAP_MS);
      statusCallback(
        `${setLabel}: arXiv ${upstream}, waiting ${Math.round(backoffMs / 1000)}s (attempt ${attempt + 1}/${retries})`
      );
      // Abort-aware: Stop must not wait out an (up to 60 s) backoff.
      await untilAborted(sleepImpl(backoffMs), abortSignal);
      continue;
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new ArxivNetworkError(data.error || `harvest-arxiv proxy HTTP ${response.status}`);
    }
    try {
      return await response.json();
    } catch (err) {
      // An abort that lands mid-body surfaces from the body read, not fetch().
      if (isAbortError(err) || abortSignal?.aborted) throw abortError();
      throw err;
    }
  }
}

function parseXmlPage(xmlString) {
  let doc;
  try {
    const parser = new DOMParser();
    doc = parser.parseFromString(xmlString, 'text/xml');
  } catch (err) {
    throw new ArxivParseError(`OAI XML parse error: ${err.message}`);
  }
  const parserErrors = doc.getElementsByTagName('parsererror');
  if (parserErrors.length > 0) {
    throw new ArxivParseError('OAI XML parse error');
  }
  // jsdom doesn't always emit <parsererror>; if root isn't OAI-PMH we treat as parse failure.
  if (
    !doc.getElementsByTagName('OAI-PMH').length &&
    !doc.getElementsByTagName('ListRecords').length
  ) {
    throw new ArxivParseError('OAI XML parse error: no OAI-PMH envelope found');
  }
  // Detect OAI-level errors. The protocol embeds these as `<error code="…">…</error>`
  // inside an HTTP 200 response, so a swallowed error returns zero records and
  // silently breaks downstream logic (e.g. fill-up steps that look empty when
  // the request was actually rejected for `badArgument`). Surface them all.
  const oaiErrors = doc.getElementsByTagName('error');
  for (const err of oaiErrors) {
    const code = err.getAttribute('code');
    if (code === 'badResumptionToken') {
      const e = new ArxivNetworkError('OAI resumption token expired');
      e.tokenExpired = true;
      throw e;
    }
    if (code === 'noRecordsMatch') {
      // Legitimate "empty result" — not an error. Return doc; caller sees 0 records.
      continue;
    }
    if (code) {
      throw new ArxivNetworkError(
        `OAI error ${code}: ${err.textContent?.trim() ?? '(no message)'}`
      );
    }
  }
  return doc;
}

/**
 * @param {Object} args
 * @param {string} args.set                            e.g. "cs" or "cs:cs:AI"
 * @param {string} args.from                           YYYY-MM-DD
 * @param {string} args.until                          YYYY-MM-DD
 * @param {string} args.password
 * @param {boolean} [args.optional]            retry less, for a request that a run can do without
 * @param {AbortSignal | {aborted: boolean}} args.abortSignal
 * @param {(msg:string)=>void} [args.statusCallback]
 * @param {typeof fetch} [args.fetchImpl]
 * @param {(ms:number)=>Promise<void>} [args.sleepImpl]   every sleep is abort-aware regardless of impl
 * @param {() => number} [args.spacingMsImpl]   jittered resumption-page spacing (ms)
 * @returns {Promise<import('./types.js').Paper[]>}
 */
export async function harvestOai({
  set,
  from,
  until,
  password,
  optional = false,
  abortSignal,
  statusCallback = () => {},
  fetchImpl = fetch,
  sleepImpl = (ms) => new Promise((r) => setTimeout(r, ms)),
  spacingMsImpl = defaultSpacingMs,
}) {
  const records = [];
  let skippedRecords = 0;
  let resumptionToken = null;
  let tokenRetryAttempts = 0;
  const setLabel = set;

  while (true) {
    throwIfAborted(abortSignal);

    const body = resumptionToken
      ? { resumptionToken, password }
      : { set, from, until, metadataPrefix: 'arXivRaw', password };

    let pageData;
    try {
      pageData = await fetchPageWithRetry({
        body,
        fetchImpl,
        sleepImpl,
        abortSignal,
        statusCallback,
        setLabel,
        optional,
      });
    } catch (err) {
      if (
        err instanceof ArxivNetworkError &&
        err.tokenExpired &&
        tokenRetryAttempts < TOKEN_RETRY_COUNT
      ) {
        tokenRetryAttempts += 1;
        resumptionToken = null; // restart from scratch
        records.length = 0; // discard partial — we don't know how far we got
        skippedRecords = 0;
        // ToU spacing before the restart request — same as resumption pages.
        await untilAborted(sleepImpl(spacingMsImpl()), abortSignal);
        continue;
      }
      throw err;
    }
    // A page can resolve in the same tick the run was stopped; don't parse or
    // accumulate it on behalf of a stopped run.
    throwIfAborted(abortSignal);

    let doc;
    try {
      doc = parseXmlPage(pageData.xml);
    } catch (err) {
      if (
        err instanceof ArxivNetworkError &&
        err.tokenExpired &&
        tokenRetryAttempts < TOKEN_RETRY_COUNT
      ) {
        tokenRetryAttempts += 1;
        resumptionToken = null;
        records.length = 0;
        skippedRecords = 0;
        // ToU spacing before the restart request — same as resumption pages.
        await untilAborted(sleepImpl(spacingMsImpl()), abortSignal);
        continue;
      }
      throw err;
    }

    const recordEls = doc.getElementsByTagName('record');
    for (const recordEl of recordEls) {
      // Per-record parse guard, mirroring the Atom path (fetchAtom.js):
      // one malformed record (e.g. arXivRaw metadata with no parseable
      // <version>) must not abort the whole harvest — in auto mode an
      // uncaught ArxivParseError here would trip the circuit breaker and
      // degrade the entire run to the Atom fallback. Skip it and warn.
      try {
        const paper = parseOaiRecord(recordEl);
        if (paper) records.push(paper);
      } catch (err) {
        // Only malformed OAI data is skippable; anything else is a
        // programming error that must surface, not a silently dropped record.
        if (!(err instanceof ArxivParseError)) throw err;
        skippedRecords += 1;
        console.warn('parseOaiRecord threw:', err);
      }
    }

    resumptionToken = (pageData.resumptionToken ?? '').trim();
    if (!resumptionToken) break;

    // ToU spacing between resumption pages. Jittered 3000–5000 ms (3 s is
    // arXiv's floor; deterministic spacing trips their sliding-window
    // heuristics more often). spacingMsImpl is injectable for tests.
    await untilAborted(sleepImpl(spacingMsImpl()), abortSignal);
  }

  // The last page exits the loop above BEFORE the top-of-loop abort check, so
  // re-check here: a stopped run must not hand a finished harvest back to a
  // caller that would go on to reset results and bill the LLM stages.
  throwIfAborted(abortSignal);

  if (skippedRecords > 0) {
    statusCallback(
      `⚠ ${setLabel}: skipped ${skippedRecords} malformed OAI record${skippedRecords > 1 ? 's' : ''}`
    );
  }

  return records;
}
