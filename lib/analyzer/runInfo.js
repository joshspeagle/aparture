// Which run some results, a briefing or a feedback event belongs to, and
// whether that run was a test. The results slice holds the run's identity, the
// session files keep it through a reload, and briefings and feedback events
// copy it. Every other module asks here.

import { isTestRunEntry } from '../briefing/buildIndexEntry.js';
import { localDateStr } from '../dates.js';
import { makeId } from '../makeId.js';

/** The identity of a run that starts now. Its date stays the same past midnight. */
export function newRunInfo({ isDryRun = false, useTestPapers = false } = {}) {
  return {
    runId: makeId(),
    runDate: localDateStr(),
    fromDryRun: isDryRun,
    fromTestPapers: useTestPapers,
  };
}

/** The identity stored with `results`, without the papers. */
export function runInfoOf(results) {
  const { runId, runDate, fromDryRun, fromTestPapers } = results ?? {};
  return { runId, runDate, fromDryRun, fromTestPapers };
}

/** True for the results of a Dry Run or a Minimal API Test. */
export function isTestResults(results) {
  return Boolean(results?.fromDryRun || results?.fromTestPapers);
}

/** What feedback on these results records. Results saved by older versions have no date. */
export function resultsStamp(results) {
  return {
    runId: results?.runId,
    briefingDate: results?.runDate ?? localDateStr(),
    testMode: isTestResults(results),
  };
}

/** What feedback on a saved briefing records. */
export function briefingStamp(entry) {
  return { runId: entry?.runId, briefingDate: entry?.date, testMode: isTestRunEntry(entry) };
}

/**
 * Equal for two items of the same run. Items stored before runs had IDs are
 * told apart by their date.
 * @param {{runId?: string, briefingDate?: string}} item  a feedback event or a stamp
 */
export function runKey(item) {
  return item.runId ?? item.briefingDate;
}
