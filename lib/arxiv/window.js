// Builds the HarvestWindow a run fetches from its config and from the date
// the last saved briefing covered (lib/arxiv/coverage.js).
//
// Windows are measured in announcement dates, which OAI-PMH reports as each
// record's datestamp. One announcement spans at least two submission dates
// (its cutoff is 14:00 Eastern Time), so selecting on submission dates drops
// part of every batch. `until` stays null: arXiv's OAI-PMH guide asks
// harvesters to start from the last harvest and to leave the end date unset.

// Longest ordinary gap between two announcements, and between a submission and
// its announcement (see isNewSubmission in coverage.js).
export const ANNOUNCE_LAG_BUFFER_DAYS = 7;

// Longest gap a run catches up on. A month of a large archive is already a
// slow harvest, and older papers would arrive long after they were news.
export const MAX_CATCH_UP_DAYS = 30;

/**
 * Shift an ISO date string (`YYYY-MM-DD`) by `deltaDays` in UTC.
 *
 * @param {string} yyyymmdd
 * @param {number} deltaDays
 * @returns {string}
 */
export function shiftIsoDate(yyyymmdd, deltaDays) {
  const d = new Date(`${yyyymmdd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

// Papers are listed under econ.EM, econ.GN or econ.TH, never under bare "econ",
// which earlier versions of the category list offered and configs still hold.
const ECONOMICS = ['econ.EM', 'econ.GN', 'econ.TH'];

function selectedSubcategories(categories = []) {
  const codes = categories.filter((c) => c.trim());
  return [...new Set(codes.flatMap((c) => (c === 'econ' ? ECONOMICS : c)))];
}

/**
 * @param {Object} config  analyzer config (selectedCategories, daysBack, ...)
 * @param {Object} [options]
 * @param {Date} [options.now]
 * @param {string | null} [options.coveredThrough]  newest announcement date an
 *   earlier briefing covered. Null fetches the newest `daysBack` announcements.
 * @param {boolean} [options.latestOnly]  fetch the newest announcement alone
 * @returns {import('./types.js').HarvestWindow}
 */
export function buildHarvestWindow(
  config,
  { now = new Date(), coveredThrough = null, latestOnly = false } = {}
) {
  const today = now.toISOString().slice(0, 10);
  const targetDaysBack = latestOnly ? 1 : Math.max(1, config.daysBack ?? 1);
  // Five announcements take seven days.
  const reach = Math.floor(((targetDaysBack - 1) * 7) / 5) + ANNOUNCE_LAG_BUFFER_DAYS;
  const firstRunFrom = shiftIsoDate(today, -reach);

  let since = null;
  let from = firstRunFrom;
  if (coveredThrough && !latestOnly) {
    const oldest = shiftIsoDate(today, -MAX_CATCH_UP_DAYS);
    since = coveredThrough < oldest ? oldest : coveredThrough;
    // The covered date is included again on purpose. A run can land while
    // arXiv is still publishing that day's records, and the seen-papers index
    // removes the repeats. A larger `daysBack` keeps its longer reach.
    from = targetDaysBack > 1 && firstRunFrom < since ? firstRunFrom : since;
  }

  return {
    from,
    until: null,
    today,
    since,
    targetDaysBack,
    selectedSubcategories: selectedSubcategories(config.selectedCategories),
    fillupSchedule: config.lookbackExtensions ?? [3, 7, 14],
    minPapersPerSubcategory: config.minPapersPerSubcategory ?? 5,
    mode: config.arxivIngestion ?? 'auto',
    windowSemantics: config.arxivWindowSemantics ?? 'submitted-only',
    cacheTtlMinutes: config.arxivCacheTtlMinutes ?? 60,
  };
}
