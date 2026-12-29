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
 * @typedef {Object} HarvestWindow
 * @property {string} today                           Last announcement date that the run covers: the UTC date of the
 *   run, or the day before while the announcement of that date still arrives.
 * @property {string} from                            First announcement date requested, inclusive.
 * @property {string | null} until                    Last announcement date requested; null leaves the end open.
 * @property {string | null} since                    Newest announcement date an earlier run covered, at most
 *   30 days back; null on a first run.
 * @property {string[]} selectedSubcategories         e.g. ["cs.AI", "cs.LG", "stat.ML"].
 */

/**
 * @typedef {Object} HarvestResult
 * @property {Paper[]} papers
 * @property {string[]} truncated                     Subcategories for which Atom's result cap hid papers.
 * @property {string | null} waiting                  Date of an announcement that was left out because it still arrives.
 * @property {{from: string, through: string | null}} coverage
 *   First announcement date kept, and newest date the harvest reached.
 */

export {};
