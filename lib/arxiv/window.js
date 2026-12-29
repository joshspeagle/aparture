// Builds the HarvestWindow of a run from the reader's categories and from the date
// that the last run covered (coverage.js).
//
// Windows are measured in announcement dates, which OAI-PMH reports as each
// record's datestamp. One announcement spans at least two submission dates
// (its cutoff is 14:00 Eastern Time), so selecting on submission dates drops
// part of every batch. `until` stays null: arXiv's OAI-PMH guide asks
// harvesters to start from the last harvest and to leave the end date unset.

// Longest ordinary gap between two announcements, and between a submission and
// its announcement (see isNewSubmission in coverage.js).
export const ANNOUNCE_LAG_BUFFER_DAYS = 7;

// UTC time from which the records of an announcement count as complete on its
// date. arXiv sends it at 20:00 Eastern Time and says that OAI-PMH has it at about
// 22:30, which is 03:30 UTC in winter (info.arxiv.org/help/oa). On 2026-12-29,
// papers still came until 04:49 UTC, in steps with up to half an hour between
// them, so the time has a margin. The skill's aparture.py has the same one.
export const COMPLETE_FROM = '06:00';

// Longest gap a run catches up on. A month of a large archive is already a
// slow harvest, and older papers would arrive long after they were news.
const MAX_CATCH_UP_DAYS = 30;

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

export const isWeekday = (isoDate) =>
  ![0, 6].includes(new Date(`${isoDate}T00:00:00Z`).getUTCDay());

// Papers are listed under econ.EM, econ.GN or econ.TH, never under bare "econ",
// which earlier versions of the category list offered and configs still hold.
const ECONOMICS = ['econ.EM', 'econ.GN', 'econ.TH'];

function selectedSubcategories(categories) {
  const codes = categories.filter((c) => c.trim());
  return [...new Set(codes.flatMap((c) => (c === 'econ' ? ECONOMICS : c)))];
}

/**
 * @param {Object} options
 * @param {string[]} options.categories
 * @param {Date} [options.now]
 * @param {Date} [options.clock]  the present, when `now` is an earlier time
 * @param {string | null} [options.coveredThrough]  newest announcement date an
 *   earlier run covered. Null fetches the newest announcement.
 * @param {boolean} [options.latestOnly]  fetch the newest announcement alone
 * @returns {import('./types.js').HarvestWindow}
 */
export function buildHarvestWindow({
  categories,
  now = new Date(),
  clock = now,
  coveredThrough = null,
  latestOnly = false,
}) {
  const utcDay = now.toISOString().slice(0, 10);
  // While the announcement of this date still arrives, the run ends a day
  // earlier. One that has covered the date already asks for what came since.
  const isArriving =
    isWeekday(utcDay) &&
    clock.toISOString() < `${utcDay}T${COMPLETE_FROM}` &&
    !(coveredThrough >= utcDay);
  const today = isArriving ? shiftIsoDate(utcDay, -1) : utcDay;
  let since = null;
  if (coveredThrough && !latestOnly) {
    const oldest = shiftIsoDate(today, -MAX_CATCH_UP_DAYS);
    since = coveredThrough < oldest ? oldest : coveredThrough;
  }
  return {
    // The covered date is included again on purpose. A run can land while
    // arXiv is still publishing that day's records, and the memory folder's
    // list of screened papers removes the repeats.
    from: since ?? shiftIsoDate(today, -ANNOUNCE_LAG_BUFFER_DAYS),
    until: null,
    today,
    since,
    selectedSubcategories: selectedSubcategories(categories),
  };
}
