// Which announcements a run covers. arXiv announces new papers in batches,
// and OAI-PMH stamps each record with the UTC date of its batch. A run
// selects whole batches, and the seen-papers index remembers the newest one
// a saved briefing covered so that the next run continues from it.

import { ANNOUNCE_LAG_BUFFER_DAYS, MAX_CATCH_UP_DAYS, shiftIsoDate } from './window.js';

// Metadata key in the seen-papers index (app) and in seen.json (runner).
export const COVERED_THROUGH_KEY = '_coveredThrough';

// A gap of more announcement days than this is worth a question before a run.
const LONG_GAP_DAYS = 3;

// The regular schedule announces a paper at most this many days after its
// submission date in UTC (Friday's date, announced on Tuesday's).
export const MAX_REGULAR_LAG_DAYS = 4;

// arXiv's moderators can hold a paper for weeks before announcing it.
const MAX_HOLD_DAYS = 30;

// A holiday can delay a batch by several days.
const MAX_BATCH_DELAY_DAYS = 7;

const isWeekday = (isoDate) => ![0, 6].includes(new Date(`${isoDate}T00:00:00Z`).getUTCDay());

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
 * The announcement dates a run keeps. `newest` is the first date of the newest
 * `targetDaysBack` batches, and `latest` is the date of the last batch. `from`
 * reaches back to the last covered batch when that is earlier.
 *
 * @param {import('./types.js').Paper[]} papers  papers in the selected categories
 * @param {import('./types.js').HarvestWindow} window
 */
export function selectionStart(papers, { from, since = null, targetDaysBack = null }) {
  if (targetDaysBack === null) return { from, newest: from, latest: null };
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
  const batches = [];
  for (const date of [...lastExpected.keys()].sort()) {
    if (batches.length === 0 || lastExpected.get(date) > batches.at(-1)) batches.push(date);
  }
  const newest = batches.at(-targetDaysBack) ?? batches[0] ?? from;
  return {
    from: since !== null && since < newest ? since : newest,
    newest,
    latest: batches.at(-1) ?? null,
  };
}

/** First submission date to ask Atom for, given the batches a run wants. */
export function atomStart({ from, today, since, targetDaysBack }) {
  if (!today) return from;
  const recent = previousAnnouncementDay(today, targetDaysBack);
  return shiftIsoDate(since && since < recent ? since : recent, -MAX_REGULAR_LAG_DAYS);
}

/**
 * Newest announcement that a list of records shows to be out, or null. An edit
 * gives a paper a later datestamp, on days without an announcement too, so the
 * schedule's date for its submission counts when it is earlier.
 */
export const newestAnnounced = (records) =>
  records.reduce((newest, paper) => {
    const expected = expectedFor(paper);
    const date = paper.announced < expected ? paper.announced : expected;
    return date && !(newest >= date) ? date : newest;
  }, null);

/**
 * The covered date at which both sources return `paper` again. Atom's date
 * is earlier than OAI's for a delayed batch. A paper that moderators held
 * keeps its announcement date, because going back to its submission would
 * request weeks of papers.
 */
export function returnsFrom(paper) {
  const announced = announcedOn(paper);
  const expected = expectedFor(paper);
  const isDelayed =
    expected < announced && expected >= shiftIsoDate(announced, -MAX_BATCH_DELAY_DAYS);
  return isDelayed ? expected : announced;
}

/**
 * Newest announcement date a harvest reached, stored once its briefing is
 * saved. The next run can continue from it with either source. The earlier of
 * the two sources' newest dates counts, because one can publish a batch before
 * the other.
 */
export function coveredDate(records, { since = null }) {
  const reported = newestAnnounced(records.filter((p) => p.announced));
  const estimated = newestAnnounced(records.filter((p) => !p.announced));
  const reached =
    reported && estimated && estimated < reported ? estimated : (reported ?? estimated);
  return since && !(reached > since) ? since : reached;
}

/**
 * Drops the seen papers that a catch-up window repeats, for readers who keep
 * duplicates: they asked to see the newest `daysBack` announcements again.
 */
export function withoutCaughtUpRepeats(papers, seenIndex, { from, newest } = {}) {
  return papers.filter((p) => {
    const date = announcedOn(p);
    return !(seenIndex[p.id] && date >= from && date < newest);
  });
}

/**
 * What a briefing records about its announcements: the first and last date of
 * the papers it kept, for the reader, and the newest date the harvest
 * reached, from which the next run continues. Fill-up papers predate the
 * window and do not count. `start` is the first date of the harvest, and `latest`
 * is its last batch.
 */
export function coverageOf(papers, { from, latest = null, through } = {}) {
  if (!through) return null;
  const dates = papers
    .map(announcedOn)
    .filter((date) => date >= from)
    .sort();
  return { from: dates[0] ?? null, to: dates.at(-1) ?? null, start: from, latest, through };
}

/**
 * What a run that found nothing relevant records in place of a briefing. The
 * newest announcement stays unseen and is requested again, so the reader can
 * adjust the criteria and screen it once more. `earlier` lists the other papers,
 * which count as seen.
 *
 * @param {import('./types.js').Paper[]} papers
 * @param {{latest?: string | null, through?: string | null} | null} coverage
 */
export function coverageWithoutBriefing(papers, coverage) {
  const { latest, through } = coverage ?? {};
  if (!through) return { covered: null, earlier: [] };
  return {
    covered: latest && latest < through ? latest : through,
    earlier: papers.filter((p) => announcedOn(p) < (latest ?? through)),
  };
}

/** Moves the covered date forward. Returns whether the index changed. */
export function advanceCovered(index, covered) {
  if (!covered || index[COVERED_THROUGH_KEY] >= covered) return false;
  index[COVERED_THROUGH_KEY] = covered;
  return true;
}

/**
 * Announcement date that a run on `day` covered, when it stored none. Such runs
 * stopped at the day before, and the reader's calendar can be a day ahead of UTC.
 */
export const coveredByRunOn = (day) => shiftIsoDate(day, -2);

/**
 * Newest announcement date an earlier briefing covered, or null before the
 * first one. An index without a stored date holds the days papers were first
 * seen.
 *
 * @param {Record<string, string>} seenIndex
 */
export function coveredThrough(seenIndex) {
  const stored = seenIndex?.[COVERED_THROUGH_KEY];
  if (stored) return stored;
  let newest = null;
  for (const [id, date] of Object.entries(seenIndex ?? {})) {
    if (!id.startsWith('_') && (newest === null || date > newest)) newest = date;
  }
  return newest && coveredByRunOn(newest);
}

/** The announcement day `count` weekdays before `today`. */
function previousAnnouncementDay(today, count) {
  let date = today;
  for (let left = count; left > 0;) {
    date = shiftIsoDate(date, -1);
    if (isWeekday(date)) left -= 1;
  }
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

/**
 * The announcements a run would catch up on, when there are enough of them to
 * ask the reader first. Null when a run can simply start.
 *
 * @param {Record<string, string>} seenIndex
 * @param {Date} [now]
 * @returns {{covered: string, announcements: number, capped: boolean} | null}
 */
export function longGap(seenIndex, now = new Date()) {
  const covered = coveredThrough(seenIndex);
  if (!covered) return null;
  const today = now.toISOString().slice(0, 10);
  const announcements = announcementDaysSince(covered, today);
  if (announcements <= LONG_GAP_DAYS) return null;
  return { covered, announcements, capped: covered < shiftIsoDate(today, -MAX_CATCH_UP_DAYS) };
}

const dayMonth = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
});

/** "Dec 18", or "Dec 18 to Dec 22" for a range. */
export function formatCoverage(from, through = from) {
  const [first, last] = [from, through].map((d) => dayMonth.format(new Date(`${d}T00:00:00Z`)));
  return first === last ? first : `${first} to ${last}`;
}
