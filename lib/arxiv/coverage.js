// Which announcements a run covers. arXiv announces new papers in batches,
// and OAI-PMH stamps each record with the UTC date of its batch. A run
// selects whole batches, and the memory folder remembers the newest one that a
// run covered, so that the next run continues from it.

import { ANNOUNCE_LAG_BUFFER_DAYS, isWeekday, shiftIsoDate } from './window.js';

// The regular schedule announces a paper at most this many days after its
// submission date in UTC (Friday's date, announced on Tuesday's).
const MAX_REGULAR_LAG_DAYS = 4;

// arXiv's moderators can hold a paper for weeks before announcing it.
const MAX_HOLD_DAYS = 30;

const easternClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

/**
 * The announcement date arXiv's published schedule gives a submission.
 * Submissions close at 14:00 Eastern Time on weekdays and are announced at
 * 20:00, which is the next day in UTC. Friday's batch is announced on Sunday.
 * Holidays and moderation holds are later than this estimate. It serves the
 * Atom API, which reports submission times alone.
 *
 * @param {string} submitted  ISO timestamp, or an ISO date (read as 00:00 UTC)
 * @returns {string | null} YYYY-MM-DD
 */
export function expectedAnnouncementDate(submitted) {
  const at = new Date(submitted);
  if (Number.isNaN(at.getTime())) return null;
  const part = Object.fromEntries(easternClock.formatToParts(at).map((p) => [p.type, p.value]));
  let cutoffDay = `${part.year}-${part.month}-${part.day}`;
  if (Number(part.hour) >= 14) cutoffDay = shiftIsoDate(cutoffDay, 1);
  while (!isWeekday(cutoffDay)) cutoffDay = shiftIsoDate(cutoffDay, 1);
  const announced = shiftIsoDate(cutoffDay, 1);
  return isWeekday(announced) ? announced : shiftIsoDate(announced, 2);
}

const expectedFor = (paper) => expectedAnnouncementDate(paper.submitted ?? paper.published ?? '');

/** Announcement date of a harvested paper: reported by OAI, estimated for Atom. */
export function announcedOn(paper) {
  return paper.announced ?? expectedFor(paper);
}

/**
 * Whether a record is a new paper, as opposed to a revision or a metadata
 * change of an older one. OAI-PMH reports all three alike.
 *
 * @param {import('./types.js').Paper} paper
 * @param {string} from  first announcement date of the window being selected
 */
export function isNewSubmission(paper, from) {
  const submitted = (paper.published ?? '').slice(0, 10);
  if (submitted >= shiftIsoDate(from, -ANNOUNCE_LAG_BUFFER_DAYS)) return true;
  // Older and never revised: held by moderators until now, or newly
  // cross-listed into one of the reader's categories.
  const announced = announcedOn(paper);
  return (
    paper.revised === false &&
    announced !== null &&
    submitted >= shiftIsoDate(announced, -MAX_HOLD_DAYS)
  );
}

/**
 * First announcement date that a run keeps: the date of the newest batch, or of
 * the last covered one when that is earlier.
 *
 * @param {import('./types.js').Paper[]} papers  papers in the selected categories
 * @param {import('./types.js').HarvestWindow} window
 * @returns {string} YYYY-MM-DD
 */
export function selectionStart(papers, { from, since }) {
  const lastExpected = new Map();
  for (const paper of papers) {
    const date = announcedOn(paper);
    if (!date || !isWeekday(date) || !isNewSubmission(paper, date)) continue;
    const expected = expectedFor(paper);
    if (!(lastExpected.get(date) >= expected)) lastExpected.set(date, expected);
  }
  // A new batch comes on a weekday and brings papers that the schedule gives a
  // later date than the batch before it. Any other date holds edits to papers
  // announced earlier.
  let newest = null;
  for (const date of [...lastExpected.keys()].sort()) {
    if (newest === null || lastExpected.get(date) > newest) newest = date;
  }
  newest ??= from;
  return since !== null && since < newest ? since : newest;
}

/**
 * Leaves out the papers of an announcement after `today`, which still arrives.
 * A paper of an earlier announcement that was revised since carries the later
 * date too. It is kept with the date `today`, because the next run would take it
 * for an old one. After a holiday, the dates estimated for Atom are too early,
 * and papers of the new batch can stay in.
 *
 * @param {import('./types.js').Paper[]} records
 * @param {string} today
 * @returns {{records: import('./types.js').Paper[], waiting: string | null}}
 */
export function withoutArriving(records, today) {
  let waiting = null;
  const kept = records.flatMap((paper) => {
    const date = announcedOn(paper);
    if (!(date > today)) return paper;
    if (paper.revised && expectedFor(paper) <= today) return { ...paper, announced: today };
    if (!(waiting >= date)) waiting = date;
    return [];
  });
  return { records: kept, waiting };
}

/** First submission date to ask Atom for, given the batches a run wants. */
export function atomStart({ today, since }) {
  const recent = previousAnnouncementDay(today);
  return shiftIsoDate(since && since < recent ? since : recent, -MAX_REGULAR_LAG_DAYS);
}

/**
 * Newest announcement that a list of records shows to be out, or null. An edit
 * gives a paper a later datestamp, on days without an announcement too, so the
 * schedule's date for its submission counts when it is earlier.
 */
const newestAnnounced = (records) =>
  records.reduce((newest, paper) => {
    const expected = expectedFor(paper);
    const date = paper.announced < expected ? paper.announced : expected;
    return date && !(newest >= date) ? date : newest;
  }, null);

/**
 * Newest announcement date a harvest reached, stored once its briefing is
 * saved. The next run can continue from it with either source. The earlier of
 * the two sources' newest dates counts, because one can publish a batch before
 * the other.
 */
export function coveredDate(records, { since }) {
  const reported = newestAnnounced(records.filter((p) => p.announced));
  const estimated = newestAnnounced(records.filter((p) => !p.announced));
  const reached =
    reported && estimated && estimated < reported ? estimated : (reported ?? estimated);
  return since && !(reached > since) ? since : reached;
}

/**
 * The first announcement date of the papers a run keeps, and the newest date
 * that its harvest reached, from which the next run continues. Null when the
 * harvest reached none.
 */
export function coverageOf(papers, { through }) {
  if (!through) return null;
  const [from = null] = papers.map(announcedOn).sort();
  return { from, through };
}

/** The last announcement day before `today`. */
function previousAnnouncementDay(today) {
  let date = shiftIsoDate(today, -1);
  while (!isWeekday(date)) date = shiftIsoDate(date, -1);
  return date;
}

/** Announcement days after `covered`, up to and including `today`. */
export function announcementDaysSince(covered, today) {
  let days = 0;
  for (let d = shiftIsoDate(covered, 1); d <= today; d = shiftIsoDate(d, 1)) {
    if (isWeekday(d)) days += 1;
  }
  return days;
}
