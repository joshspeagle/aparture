// The papers announced since the last run in the memory folder.

import { announcementDaysSince, coverageOf } from '../arxiv/coverage.js';
import { buildHarvestWindow, COMPLETE_FROM, shiftIsoDate } from '../arxiv/window.js';
import { harvestHere } from '../headless/harvestHere.js';
import { MemoryFolderError } from '../memory/folder.js';
import { coveredThrough, screenedSince } from '../memory/papers.js';
import { ARXIV_CATEGORIES } from '../../utils/arxivCategories.js';

const SEEN_DAYS = 90; // FORMAT.md, "New papers".

const KNOWN = new Set(
  Object.values(ARXIV_CATEGORIES).flatMap(({ subcategories }) =>
    Object.values(subcategories).map(({ code }) => code)
  )
);
KNOWN.add('econ'); // buildHarvestWindow puts its three categories in its place.

/** Throws when a category is not one that arXiv has. */
export function checkCategories(categories) {
  if (!categories?.length) throw new MemoryFolderError('Choose your arXiv categories first.');
  const unknown = categories.filter((code) => !KNOWN.has(code));
  if (unknown.length === 0) return;
  throw new MemoryFolderError(
    `These are not single arXiv categories, such as stat.ME: ${unknown.join(', ')}.`
  );
}

/**
 * @param {string} dir  the memory folder
 * @param {string[]} categories
 * @param {Object} [options]
 * @param {Date} [options.now]  an earlier time leaves out what was announced since
 * @param {boolean} [options.latestOnly]  the newest announcement alone
 * @param {AbortSignal} [options.signal]
 * @param {(line: string) => void} [options.log]
 * @returns {Promise<{from: string | null, through: string | null, papers: object[],
 *   gaps: string[], isComplete: boolean, addedLater?: {date: string, papers: number}}>}
 *   `from` is the first announcement date of the papers, and `through` the newest
 *   date that the harvest reached. `isComplete` is false when arXiv cut a list short.
 *   `addedLater` counts the papers of dates that an earlier run covered, with the newest date
 */
export async function fetchNew(dir, categories, { now, latestOnly, signal, log = () => {} } = {}) {
  checkCategories(categories);
  const covered = await coveredThrough(dir);
  const clock = new Date();
  const window = buildHarvestWindow({
    categories,
    now,
    clock,
    coveredThrough: covered,
    latestOnly,
  });
  // Without an end date the harvest reaches the real present.
  const isEarlier = now && now.toISOString().slice(0, 10) < clock.toISOString().slice(0, 10);
  if (isEarlier) window.until = window.today;
  const days = window.since && announcementDaysSince(window.since, window.today);
  log(
    window.since
      ? `Papers announced since ${window.since}${days ? `, about ${days} announcements` : ''}.`
      : 'The newest announcement.'
  );
  const { papers, coverage, truncated, waiting } = await harvestHere(window, { log, signal });
  if (waiting && !isEarlier) {
    log(
      `arXiv's records of an announcement are usually complete by ${COMPLETE_FROM} UTC. The papers of ${waiting} are left for the next run.`
    );
  }
  const seen = await screenedSince(dir, shiftIsoDate(window.today, -SEEN_DAYS));
  const fresh = papers.filter((paper) => !seen.has(paper.id));
  const { from = null, through = null } = coverageOf(fresh, coverage) ?? {};
  const gaps = truncated.map((category) => `arXiv sent only part of its list for ${category}.`);
  // `--latest`, or a gap longer than a run covers.
  const start = window.since ?? coverage.from;
  if (covered && announcementDaysSince(covered, start) > 1) {
    gaps.push(`Announcements after ${covered} and before ${start} are left out.`);
  }
  // The dates that arXiv reported. An estimate for Atom can be too early for a held paper.
  const late = covered ? fresh.map((p) => p.announced).filter((date) => date <= covered) : [];
  const addedLater = late.length > 0 && { date: late.sort().at(-1), papers: late.length };
  if (addedLater) {
    log(`${late.length} papers announced by ${addedLater.date} that the last run did not screen.`);
  }
  return {
    covered,
    from,
    through,
    papers: fresh,
    gaps,
    isComplete: truncated.length === 0,
    ...(addedLater && { addedLater }),
  };
}
