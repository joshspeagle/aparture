// Top-level arXiv ingestion orchestrator across OAI-PMH, Atom fallback,
// subcategory lookback fill-ups, and localStorage caching.

import { fetchAtom as defaultFetchAtom } from './fetchAtom.js';
import { harvestOai as defaultHarvestOai } from './harvestOai.js';
import { groupByPrefix } from './sets.js';
import { applyFillups } from './fillups.js';
import { lookup as cacheLookup, store as cacheStore } from './cache.js';
import { arxivSpacingMs as defaultSpacingMs, arxivSleep as defaultSleep } from './spacing.js';
import { shiftIsoDate } from './window.js';
import {
  MAX_REGULAR_LAG_DAYS,
  announcedOn,
  atomStart,
  coveredDate,
  isNewSubmission,
  newestAnnounced,
  selectionStart,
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

async function harvestPrefixViaOai({
  prefix,
  subcategories,
  window,
  password,
  abortSignal,
  statusCallback,
  harvestOaiImpl,
}) {
  const ttlMinutes = window.cacheTtlMinutes ?? 0;
  // An open-ended harvest goes stale when the next batch is out, however long
  // the TTL, so the key carries the day of the request.
  const cachedUntil = window.until ?? window.today;
  // The entry holds the selected papers alone, because a whole archive does
  // not fit in localStorage, so the key names the selection.
  const cachedSet = `${prefix}:${[...subcategories].sort().join(',')}`;

  if (ttlMinutes > 0) {
    const hit = cacheLookup({
      set: cachedSet,
      from: window.from,
      until: cachedUntil,
      mode: window.mode,
      ttlMinutes,
    });
    if (hit) {
      const ageMin = Math.round((Date.now() - hit.cachedAt) / 60_000);
      statusCallback(`${prefix} (cached, ${ageMin} min ago)`);
      return {
        records: hit.records,
        perPrefixEntry: {
          prefix,
          driver: 'cache',
          pages: 0,
          records: hit.records.length,
          spentMs: 0,
          cached: true,
        },
      };
    }
  }

  const t0 = Date.now();
  const records = await harvestOaiImpl({
    set: prefix,
    from: window.from,
    until: window.until,
    password,
    abortSignal,
    statusCallback,
  });

  if (ttlMinutes > 0 && !abortSignal?.aborted) {
    // The newest record stays even outside the selection: its date is the one
    // that `coveredDate` reports for the harvest.
    const reached = newestAnnounced(records);
    const newest = records.find((p) => newestAnnounced([p]) === reached);
    cacheStore({
      set: cachedSet,
      from: window.from,
      until: cachedUntil,
      mode: window.mode,
      ttlMinutes,
      records: records.filter(
        (p) => p === newest || attributeFetchedCategory(p, subcategories) !== null
      ),
    });
  }

  return {
    records,
    perPrefixEntry: {
      prefix,
      driver: 'oai',
      pages: 0,
      records: records.length,
      spentMs: Date.now() - t0,
      cached: false,
    },
  };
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

async function harvestSubcategoryViaAtom({
  subcategory,
  from,
  until,
  window,
  password,
  abortSignal,
  statusCallback,
  fetchAtomImpl,
  // Pause, Stop and spacing before each extra request of a split range.
  beforeRequest,
  // Subcategories with a cut list. Those lists are not cached, so that the
  // next run asks again.
  truncated,
}) {
  const ttlMinutes = window.cacheTtlMinutes ?? 0;
  if (ttlMinutes > 0) {
    const hit = cacheLookup({
      set: subcategory,
      from,
      until,
      mode: window.mode,
      ttlMinutes,
    });
    if (hit) {
      const ageMin = Math.round((Date.now() - hit.cachedAt) / 60_000);
      statusCallback(`${subcategory} (cached, ${ageMin} min ago)`);
      return {
        records: hit.records,
        perPrefixEntry: {
          prefix: subcategory,
          driver: 'cache',
          pages: 0,
          records: hit.records.length,
          spentMs: 0,
          cached: true,
        },
      };
    }
  }

  const t0 = Date.now();
  const records = await fetchAtomRange({
    subcategory,
    from,
    until,
    password,
    abortSignal,
    statusCallback,
    fetchAtomImpl,
    beforeRequest,
    truncated,
  });

  if (ttlMinutes > 0 && !truncated.has(subcategory) && !abortSignal?.aborted) {
    cacheStore({
      set: subcategory,
      from,
      until,
      mode: window.mode,
      ttlMinutes,
      records,
    });
  }

  return {
    records,
    perPrefixEntry: {
      prefix: subcategory,
      driver: 'atom',
      pages: 0,
      records: records.length,
      spentMs: Date.now() - t0,
      cached: false,
    },
  };
}

/**
 * @param {import('./types.js').HarvestWindow} window
 * @param {Object} deps
 * @param {string} deps.password
 * @param {AbortSignal | {aborted: boolean}} deps.abortSignal
 * @param {(msg: string) => void} [deps.statusCallback]
 * @param {(current: number, total: number) => void} [deps.progressCallback]
 * @param {() => Promise<void>} [deps.waitForResume]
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
    progressCallback = () => {},
    waitForResume,
    fetchAtomImpl = defaultFetchAtom,
    harvestOaiImpl = defaultHarvestOai,
    // Injectable so unit tests don't actually sleep 3–5 s between requests.
    spacingMsImpl = defaultSpacingMs,
    sleepImpl = defaultSleep,
  } = deps;

  // Run-wide "has any network request fired yet" flag. Shared across the broad
  // fetch AND the fill-up steps so spacing precedes every request except the
  // very first of the entire run — and so we never double-space across the
  // broad→fill-up boundary. Mutated by spaceIfNotFirst() below.
  const requestState = { firstRequestMade: false };

  // Jittered spacing between consecutive arXiv requests (3000–5000 ms). NOT
  // applied before the very first request of the run — only between them — so a
  // single-request fetch isn't needlessly delayed. See lib/arxiv/spacing.js.
  // Returns immediately (no sleep) for the first request, then sleeps the
  // jittered interval before every subsequent one.
  // Abort-aware: a Stop during the 3–5 s gap ends the harvest immediately
  // rather than letting the stopped run fire one more request.
  const spaceIfNotFirst = async () => {
    if (requestState.firstRequestMade) {
      await untilAborted(sleepImpl(spacingMsImpl()), abortSignal);
    }
    requestState.firstRequestMade = true;
  };

  const beforeRequest = async () => {
    throwIfAborted(abortSignal);
    if (waitForResume) await waitForResume();
    await spaceIfNotFirst();
  };

  // Atom selects on submission date, so it is asked for the submission dates
  // that the wanted announcements can hold.
  const atomFrom = atomStart(window);
  const atomUntil = window.today ?? window.until;
  const truncated = new Set();
  const harvestAtom = async (subcategory, from, label = '') => {
    await beforeRequest();
    statusCallback(`Fetching ${subcategory}${label}…`);
    return harvestSubcategoryViaAtom({
      subcategory,
      from,
      until: atomUntil,
      window,
      password,
      abortSignal,
      statusCallback,
      fetchAtomImpl,
      beforeRequest,
      truncated,
    });
  };

  if (!['auto', 'oai-only', 'atom-only'].includes(window.mode)) {
    throw new Error(`ingest.harvest: unknown mode "${window.mode}"`);
  }

  const allRecords = [];
  const perPrefix = [];
  let modeUsed = window.mode;
  // In auto mode the first hard OAI failure moves the rest of the run to Atom.
  let oaiTripped = false;
  const switchToAtom = (label, err) => {
    if (isAbortError(err) || abortSignal?.aborted || window.mode !== 'auto') throw err;
    oaiTripped = true;
    statusCallback(`${label}: OAI failed (${err.name}), falling back to Atom`);
    console.warn(`[arxiv] OAI failed for "${label}"; switching this run to Atom`);
  };
  // Subcategories fetched via the broad Atom path (atom-only mode or the
  // auto-mode breaker fallback), re-fetched further back below when a first
  // run finds nothing in the most recent batches.
  const atomBroadSubcats = [];

  if (window.mode === 'atom-only') {
    const total = window.selectedSubcategories.length;
    for (let i = 0; i < total; i++) {
      const subcategory = window.selectedSubcategories[i];
      const { records, perPrefixEntry } = await harvestAtom(subcategory, atomFrom);
      perPrefix.push(perPrefixEntry);
      allRecords.push(...records);
      atomBroadSubcats.push(subcategory);
      statusCallback(`✓ ${subcategory}: ${records.length} papers`);
      progressCallback(i + 1, total);
    }
  } else {
    // auto or oai-only — broad fetch per prefix, with optional Atom fallback in auto mode.
    const groups = groupByPrefix(window.selectedSubcategories);
    const prefixes = Object.keys(groups);
    let oaiUsed = false;
    let atomUsedAfterAuto = false;
    // Jittered spacing applies BETWEEN consecutive requests in this branch.
    // Requests here interleave OAI-prefix and Atom-subcategory calls, so we
    // rely on the run-wide spaceIfNotFirst() flag rather than the loop index —
    // spacing must precede every request except the very first of the run.

    for (let i = 0; i < prefixes.length; i++) {
      const prefix = prefixes[i];
      const subcatsInPrefix = groups[prefix];
      throwIfAborted(abortSignal);
      if (waitForResume) await waitForResume();

      const useOai = !oaiTripped;
      if (useOai) {
        try {
          await spaceIfNotFirst();
          statusCallback(`Fetching ${prefix} (OAI)…`);
          const { records, perPrefixEntry } = await harvestPrefixViaOai({
            prefix,
            subcategories: subcatsInPrefix,
            window,
            password,
            abortSignal,
            statusCallback,
            harvestOaiImpl,
          });
          perPrefix.push(perPrefixEntry);
          allRecords.push(...records);
          statusCallback(`✓ ${prefix}: ${records.length} records`);
          progressCallback(i + 1, prefixes.length);
          oaiUsed = true;
          continue;
        } catch (err) {
          switchToAtom(prefix, err);
        }
      }

      // Atom fallback: one call per subcategory in this prefix.
      for (const subcategory of subcatsInPrefix) {
        const { records, perPrefixEntry } = await harvestAtom(subcategory, atomFrom, ' (Atom)');
        perPrefix.push(perPrefixEntry);
        allRecords.push(...records);
        atomBroadSubcats.push(subcategory);
        statusCallback(`✓ ${subcategory}: ${records.length} papers`);
        atomUsedAfterAuto = window.mode === 'auto';
      }
      progressCallback(i + 1, prefixes.length);
    }

    // Compute modeUsed for auto mode based on what actually happened.
    if (window.mode === 'auto') {
      if (oaiUsed && atomUsedAfterAuto) modeUsed = 'auto-mixed';
      else if (oaiUsed) modeUsed = 'auto-oai';
      else modeUsed = 'auto-atom';
    }
  }

  // Atom path's records already have correct fetchedCategory; OAI path needs filtering + attribution.
  const applySelection = (records) =>
    window.mode === 'atom-only' ? records : filterToSelected(records, window.selectedSubcategories);
  let filtered = applySelection(allRecords);

  // A first run asks Atom for the most recent batches alone. Around a holiday
  // those can be empty, so reach back once as far as the OAI path would.
  const isFirstRun = Boolean(window.today) && !window.since;
  if (isFirstRun && atomBroadSubcats.length > 0 && filtered.length === 0) {
    statusCallback(`No papers in the latest announcements; looking back to ${window.from}`);
    for (const subcategory of atomBroadSubcats) {
      const { records, perPrefixEntry } = await harvestAtom(subcategory, window.from, ' (widened)');
      // The wider fetch replaces the empty first one in the run summary.
      perPrefix[perPrefix.findIndex((e) => e.prefix === subcategory)] = perPrefixEntry;
      allRecords.push(...records);
      statusCallback(`✓ ${subcategory}: ${records.length} papers (widened)`);
    }
    filtered = applySelection(allRecords);
  }

  const keepsRevisions = window.windowSemantics === 'submitted-or-updated';
  const isWanted = (p, from) =>
    announcedOn(p) >= from && (keepsRevisions || isNewSubmission(p, from));
  const { from: targetFrom, newest, latest } = selectionStart(filtered, window);
  const selected = filtered.filter((p) => isWanted(p, targetFrom));

  // Fill-ups: narrow fetch per under-served subcategory. Auto mode with breaker
  // tripped (or atom-only mode) uses Atom narrow per subcategory; otherwise OAI
  // with the narrow set. Cached separately under the narrow-set key. Each step
  // covers the announcement dates `from` to `until`, before the main window.
  const fillupFetchFn = async ({ narrowSet, from, until, subcategory }) => {
    throwIfAborted(abortSignal);
    // Jittered spacing BETWEEN consecutive arXiv requests, shared with the
    // broad fetch via the run-wide spaceIfNotFirst() flag. This covers both
    // the broad→first-fill-up boundary (the broad fetch already fired a
    // request, so the first fill-up IS spaced) and consecutive fill-up steps,
    // while never adding a leading delay when fill-ups are the only requests
    // in the run (no broad request fired → the very first fill-up isn't
    // spaced). Mirrors the broad path: spacing precedes the cache lookup, so a
    // cache hit consumes a slot just as harvestPrefixViaOai does.
    await spaceIfNotFirst();

    const ttlMinutes = window.cacheTtlMinutes ?? 0;
    const useAtom = window.mode === 'atom-only' || (window.mode === 'auto' && oaiTripped);
    const cacheKeySet = useAtom ? subcategory : narrowSet;

    if (ttlMinutes > 0) {
      // windowSemantics is part of the fill-up cache key: these entries hold
      // post-filtered records, so toggling the semantics within TTL must not
      // serve records filtered under the other setting.
      const hit = cacheLookup({
        set: cacheKeySet,
        from,
        until,
        mode: window.mode,
        windowSemantics: window.windowSemantics,
        ttlMinutes,
      });
      if (hit) return hit.records;
    }

    const request = { password, abortSignal, statusCallback, optional: true };
    let fetched;
    if (useAtom) {
      fetched = await fetchAtomRange({
        ...request,
        subcategory,
        from: shiftIsoDate(from, -MAX_REGULAR_LAG_DAYS),
        until,
        fetchAtomImpl,
        beforeRequest,
        truncated,
      });
    } else {
      try {
        fetched = await harvestOaiImpl({ ...request, set: narrowSet, from, until });
      } catch (err) {
        switchToAtom(narrowSet, err);
        modeUsed = 'auto-mixed';
        return fillupFetchFn({ narrowSet, from, until, subcategory });
      }
    }
    const records = fetched.filter((p) => isWanted(p, from) && announcedOn(p) <= until);

    if (ttlMinutes > 0 && !truncated.has(subcategory) && !abortSignal?.aborted) {
      cacheStore({
        set: cacheKeySet,
        from,
        until,
        mode: window.mode,
        windowSemantics: window.windowSemantics,
        ttlMinutes,
        records,
      });
    }

    return records;
  };

  const { papers: filledPapers, fillups } = await applyFillups({
    papers: selected,
    selectedSubcategories: window.selectedSubcategories,
    schedule: window.fillupSchedule ?? [],
    threshold: window.minPapersPerSubcategory ?? 0,
    from: targetFrom,
    fetchFn: fillupFetchFn,
  });

  const failedFillups = fillups.filter((f) => f.error);
  if (failedFillups.length > 0) {
    statusCallback(
      `⚠ No older papers could be added for ${failedFillups.map((f) => f.subcategory).join(', ')} (${failedFillups[0].error})`
    );
  }

  const deduped = dedupById(filledPapers);
  deduped.sort((a, b) => new Date(b.published) - new Date(a.published));

  // Never hand a stopped run's harvest back to the pipeline: the caller would
  // reset the previous run's results and go on to bill the LLM stages.
  throwIfAborted(abortSignal);

  return {
    papers: deduped,
    perPrefix,
    fillups,
    modeUsed,
    truncated: [...truncated],
    coverage: { from: targetFrom, newest, latest, through: coveredDate(allRecords, window) },
  };
}
