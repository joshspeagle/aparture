// Per-subcategory lookback-extension logic. Pure: caller injects fetchFn.

import { narrowSetOf } from './sets.js';
import { shiftIsoDate } from './window.js';
import { ArxivThrottledError } from './errors.js';
import { isAbortError } from '../abort.js';

/**
 * Steps cover the announcement dates just before the main window's `from`.
 *
 * @returns {Array<{extraDays: number, from: string, until: string}>}
 */
export function planFillupSteps({ from, schedule }) {
  if (!Array.isArray(schedule) || schedule.length === 0) return [];
  const steps = [];
  let prevExtraDays = 0;
  for (const extraDays of schedule) {
    const stepUntil = shiftIsoDate(from, -prevExtraDays - 1);
    const stepFrom = shiftIsoDate(from, -extraDays);
    steps.push({ extraDays, from: stepFrom, until: stepUntil });
    prevExtraDays = extraDays;
  }
  return steps;
}

/**
 * @param {Object} args
 * @param {Array} args.papers                    Papers from broad fetches (already filtered + attributed)
 * @param {string[]} args.selectedSubcategories
 * @param {number[]} args.schedule
 * @param {number} args.threshold
 * @param {string} args.from                     First announcement date of the main window
 * @param {Function} args.fetchFn                async ({narrowSet, from, until, subcategory}) => Paper[]
 * @returns {Promise<{papers, fillups}>}
 */
export async function applyFillups({
  papers,
  selectedSubcategories,
  schedule,
  threshold,
  from,
  fetchFn,
}) {
  const fillups = [];
  if (threshold <= 0 || schedule.length === 0) {
    return { papers, fillups };
  }

  const counts = Object.fromEntries(selectedSubcategories.map((s) => [s, 0]));
  const merged = [];
  const ids = new Set();
  // A cross-listed paper counts for every selected category it is listed in.
  const add = (paper) => {
    if (ids.has(paper.id)) return;
    ids.add(paper.id);
    merged.push(paper);
    for (const category of paper.categories) {
      if (counts[category] !== undefined) counts[category] += 1;
    }
  };
  papers.forEach(add);

  const steps = planFillupSteps({ from, schedule });
  // Set once arXiv has turned requests away after every retry. The remaining
  // categories then go without older papers.
  let refused = null;

  for (const subcategory of selectedSubcategories) {
    if (counts[subcategory] >= threshold) continue;
    const triggeredAt = counts[subcategory];
    const narrowSet = narrowSetOf(subcategory);
    if (!narrowSet) continue;

    let stepsUsed = 0;
    let error = refused;
    for (const step of steps) {
      if (error || counts[subcategory] >= threshold) break;
      stepsUsed += 1;
      try {
        const fetched = await fetchFn({
          narrowSet,
          from: step.from,
          until: step.until,
          subcategory,
        });
        for (const p of fetched) add({ ...p, fetchedCategory: subcategory });
      } catch (err) {
        if (isAbortError(err)) throw err;
        // Older papers are an extra, so a failure keeps everything fetched so far.
        error = err.message;
        if (err instanceof ArxivThrottledError) refused = error;
      }
    }
    fillups.push({
      subcategory,
      triggeredAt,
      finalCount: counts[subcategory],
      stepsUsed,
      ...(error ? { error } : {}),
    });
  }

  return { papers: merged, fillups };
}
