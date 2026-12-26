// lib/arxiv/types.js
//
// Shared type contracts for the arXiv ingestion layer. JSDoc-only; no
// runtime code.

/**
 * @typedef {Object} Paper
 * @property {string} id                     Versionless arXiv ID, e.g. "2504.12345".
 * @property {string} title
 * @property {string} abstract
 * @property {string[]} authors
 * @property {string} published              ISO; first-version submission date.
 * @property {string} [submitted]            ISO timestamp of `published`, on OAI records.
 * @property {string} updated                ISO; last-update date.
 * @property {string[]} categories           e.g. ["cs.AI", "cs.LG"].
 * @property {string} [announced]            OAI datestamp (YYYY-MM-DD, UTC); absent on Atom records.
 * @property {boolean} revised               True when the paper has more than one version.
 * @property {string} pdfUrl                 e.g. "https://arxiv.org/pdf/<id>".
 * @property {string} fetchedCategory        Selected subcategory we attribute this paper to.
 * @property {string|null} [comments]         Author comments from OAI arXivRaw (pages, venue, code links); null when absent.
 * @property {string|null} [license]          License URL from OAI arXivRaw, e.g. "http://creativecommons.org/licenses/by/4.0/".
 */

/**
 * @typedef {'auto' | 'oai-only' | 'atom-only'} IngestionMode
 */

/**
 * @typedef {'submitted-only' | 'submitted-or-updated'} WindowSemantics
 */

/**
 * @typedef {Object} HarvestWindow
 * @property {string} today                           UTC date of the run (YYYY-MM-DD).
 * @property {string} from                            First announcement date requested, inclusive.
 * @property {string | null} until                    Last announcement date requested; null leaves the end open.
 * @property {string | null} since                    Newest announcement date an earlier briefing covered, at most
 *   30 days back; null on a first run.
 * @property {string[]} selectedSubcategories         e.g. ["cs.AI", "cs.LG", "stat.ML"].
 * @property {number[]} fillupSchedule                Cumulative extra-day offsets, e.g. [3, 7, 14].
 * @property {number} minPapersPerSubcategory         Threshold; 0 disables fill-ups.
 * @property {IngestionMode} mode
 * @property {WindowSemantics} windowSemantics
 * @property {number} cacheTtlMinutes                 0 disables caching.
 * @property {number} [targetDaysBack]                Number of newest announcements to keep. A run with
 *   `since` keeps at least these.
 */

/**
 * @typedef {Object} HarvestPerPrefixEntry
 * @property {string} prefix                          Top-level OAI set, e.g. "cs".
 * @property {'oai' | 'atom' | 'cache'} driver
 * @property {number} pages                           OAI pages traversed (0 for atom/cache).
 * @property {number} records                         Raw record count returned.
 * @property {number} spentMs
 * @property {boolean} cached
 */

/**
 * @typedef {Object} HarvestFillupEntry
 * @property {string} subcategory                     e.g. "cs.GT".
 * @property {number} triggeredAt                     Count when fill-up fired.
 * @property {number} finalCount                      Count after fill-up.
 * @property {number} stepsUsed                       Number of fillupSchedule steps consumed.
 * @property {string} [error]                         Why the older papers could not be fetched.
 */

/**
 * @typedef {Object} HarvestResult
 * @property {Paper[]} papers
 * @property {HarvestPerPrefixEntry[]} perPrefix
 * @property {HarvestFillupEntry[]} fillups
 * @property {string[]} truncated                     Subcategories for which Atom's result cap hid papers.
 * @property {{from: string, newest: string, latest: string | null, through: string | null}} coverage
 *   First announcement date kept, first date of the newest `targetDaysBack` announcements, and
 *   newest date the harvest reached. `latest` is the date of the last announcement.
 * @property {'auto-oai' | 'auto-mixed' | 'auto-atom' | 'oai-only' | 'atom-only'} modeUsed
 *   Distinguishes what was requested (IngestionMode) from what actually ran. The `auto-*`
 *   variants only appear when `mode: 'auto'`, recording whether OAI succeeded for every
 *   prefix (auto-oai), some prefixes (auto-mixed), or none (auto-atom).
 */

export {};
