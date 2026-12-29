// Harvests the announcements that a run covers, over OAI-PMH, with the Atom API
// as the fallback.

import { fetchAtom as defaultFetchAtom } from './fetchAtom.js';
import { harvestOai as defaultHarvestOai } from './harvestOai.js';
import { groupByPrefix } from './sets.js';
import { arxivSpacingMs as defaultSpacingMs, arxivSleep as defaultSleep } from './spacing.js';
import {
  announcedOn,
  atomStart,
  coveredDate,
  isNewSubmission,
  selectionStart,
  withoutArriving,
} from './coverage.js';
import { isAbortError, throwIfAborted, untilAborted } from '../abort.js';

// First-wins dedup: a paper cross-listed under multiple selected subcategories keeps
// the fetchedCategory from whichever subcategory we hit first in iteration order.
const dedupById = (papers) => {
  const seen = new Set();
  const out = [];
  for (const p of papers) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out;
};

function attributeFetchedCategory(paper, selectedSubcategories) {
  // First selected subcategory that appears in this paper's categories.
  for (const sc of selectedSubcategories) {
    if (paper.categories.includes(sc)) return sc;
  }
  return null; // paper has no overlap with selected — caller drops it
}

function filterToSelected(papers, selectedSubcategories) {
  const out = [];
  for (const p of papers) {
    const fetchedCategory = attributeFetchedCategory(p, selectedSubcategories);
    if (fetchedCategory) out.push({ ...p, fetchedCategory });
  }
  return out;
}

const MINUTE = 60_000;
const minuteStamp = (ms) => new Date(ms).toISOString().slice(0, 16);

// Fetches one subcategory's submission-date range, halving any range that hits
// Atom's result cap until each part fits. An hour with a full page of papers
// is not split further, and its subcategory joins `truncated`. The halves share
// their boundary minute, and `harvest` removes the repeats.
async function fetchAtomRange({ fetchAtomImpl, beforeRequest, truncated, ...request }) {
  const { subcategory, from, until } = request;
  const start = Date.parse(from.length === 10 ? from : `${from}Z`);
  const end = Date.parse(until.length === 10 ? `${until}T23:59Z` : `${until}Z`);
  const divisible = end - start > 60 * MINUTE;
  let full = false;
  const records = await fetchAtomImpl({ ...request, onTruncated: () => (full = true) });
  if (!full) return records;
  if (!divisible) {
    truncated.add(subcategory);
    request.statusCallback(
      `⚠ ${subcategory}: arXiv returned its maximum number of papers for ${from} to ${until}, so some may be missing`
    );
    return records;
  }

  const middle = start + Math.floor((end - start) / 2 / MINUTE) * MINUTE;
  const halves = [];
  for (const [first, last] of [
    [start, middle],
    [middle, end],
  ]) {
    await beforeRequest();
    halves.push(
      ...(await fetchAtomRange({
        ...request,
        from: minuteStamp(first),
        until: minuteStamp(last),
        fetchAtomImpl,
        beforeRequest,
        truncated,
      }))
    );
  }
  return halves;
}

/**
 * @param {import('./types.js').HarvestWindow} window
 * @param {Object} deps
 * @param {string} deps.password
 * @param {AbortSignal | {aborted: boolean}} deps.abortSignal
 * @param {(msg: string) => void} [deps.statusCallback]
 * @param {Function} [deps.fetchAtomImpl]
 * @param {Function} [deps.harvestOaiImpl]
 * @param {() => number} [deps.spacingMsImpl]   jittered inter-request spacing (ms)
 * @param {(ms: number) => Promise<void>} [deps.sleepImpl]
 * @returns {Promise<import('./types.js').HarvestResult>}
 */
export async function harvest(window, deps) {
  const {
    password,
    abortSignal,
    statusCallback = () => {},
    fetchAtomImpl = defaultFetchAtom,
    harvestOaiImpl = defaultHarvestOai,
    // Injectable so unit tests don't actually sleep 3–5 s between requests.
    spacingMsImpl = defaultSpacingMs,
    sleepImpl = defaultSleep,
  } = deps;

  // Jittered spacing between consecutive arXiv requests (3000–5000 ms, see
  // spacing.js), but not before the first request of the run. Abort-aware: a
  // Stop during the gap ends the harvest at once, so the stopped run sends no
  // further request.
  let firstRequestMade = false;
  const beforeRequest = async () => {
    throwIfAborted(abortSignal);
    if (firstRequestMade) await untilAborted(sleepImpl(spacingMsImpl()), abortSignal);
    firstRequestMade = true;
  };

  // Atom selects on submission date, so it is asked for the submission dates
  // that the wanted announcements can hold.
  const atomFrom = atomStart(window);
  const truncated = new Set();
  const harvestAtom = async (subcategory, from, label) => {
    await beforeRequest();
    statusCallback(`Fetching ${subcategory}${label}…`);
    return fetchAtomRange({
      subcategory,
      from,
      until: window.today,
      password,
      abortSignal,
      statusCallback,
      fetchAtomImpl,
      beforeRequest,
      truncated,
    });
  };

  const allRecords = [];
  // The first hard OAI failure moves the rest of the run to Atom.
  let oaiTripped = false;
  // Subcategories fetched from Atom, fetched again further back below when a
  // first run finds nothing in the most recent batches.
  const atomSubcategories = [];

  for (const [prefix, subcategories] of Object.entries(
    groupByPrefix(window.selectedSubcategories)
  )) {
    if (!oaiTripped) {
      try {
        await beforeRequest();
        statusCallback(`Fetching ${prefix} (OAI)…`);
        const records = await harvestOaiImpl({
          set: prefix,
          from: window.from,
          until: window.until,
          password,
          abortSignal,
          statusCallback,
        });
        allRecords.push(...records);
        statusCallback(`✓ ${prefix}: ${records.length} records`);
        continue;
      } catch (err) {
        if (isAbortError(err) || abortSignal?.aborted) throw err;
        oaiTripped = true;
        statusCallback(`${prefix}: OAI failed (${err.name}), falling back to Atom`);
        console.warn(`[arxiv] OAI failed for "${prefix}"; switching this run to Atom`);
      }
    }

    // Atom fallback: one call per subcategory in this prefix.
    for (const subcategory of subcategories) {
      const records = await harvestAtom(subcategory, atomFrom, ' (Atom)');
      allRecords.push(...records);
      atomSubcategories.push(subcategory);
      statusCallback(`✓ ${subcategory}: ${records.length} papers`);
    }
  }

  let { records, waiting } = withoutArriving(allRecords, window.today);
  let filtered = filterToSelected(records, window.selectedSubcategories);

  // A first run asks Atom for the most recent batches alone. Around a holiday
  // those can be empty, so reach back once as far as the OAI path would.
  if (!window.since && atomSubcategories.length > 0 && filtered.length === 0) {
    statusCallback(`No papers in the latest announcements; looking back to ${window.from}`);
    for (const subcategory of atomSubcategories) {
      const records = await harvestAtom(subcategory, window.from, ' (widened)');
      allRecords.push(...records);
      statusCallback(`✓ ${subcategory}: ${records.length} papers (widened)`);
    }
    ({ records, waiting } = withoutArriving(allRecords, window.today));
    filtered = filterToSelected(records, window.selectedSubcategories);
  }

  const from = selectionStart(filtered, window);
  const papers = dedupById(
    filtered.filter((p) => announcedOn(p) >= from && isNewSubmission(p, from))
  );
  papers.sort((a, b) => new Date(b.published) - new Date(a.published));

  // Never hand a stopped run's harvest back: the caller would go on to bill
  // the model calls.
  throwIfAborted(abortSignal);

  return {
    papers,
    truncated: [...truncated],
    waiting,
    coverage: { from, through: coveredDate(records, window) },
  };
}
