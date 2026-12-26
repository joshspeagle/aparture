// What a run reports besides its results: errors, the activity log, declined
// calls, papers skipped for a reCAPTCHA, and the briefing error. It is stored in
// the hot tier alone, and each list is cut to a budget, newest entries first.

const MAX_CHARS = {
  errors: 20_000,
  statusLog: 20_000,
  refusals: 20_000,
  skippedDueToRecaptcha: 10_000,
};
// A provider's error page can be long.
const MAX_LINE_CHARS = 4_000;

const clip = (entry) =>
  typeof entry === 'string' && entry.length > MAX_LINE_CHARS
    ? `${entry.slice(0, MAX_LINE_CHARS)}…`
    : entry;

function newestWithin(list, maxChars) {
  const kept = [];
  let chars = 0;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const entry = clip(list[i]);
    chars += JSON.stringify(entry).length;
    if (chars > maxChars) break;
    kept.unshift(entry);
  }
  return kept;
}

/** The run log of the analyzer store's `state`, small enough for localStorage. */
export function runLogOf({ processing, refusals, skippedDueToRecaptcha, briefingUI }) {
  const { errors, statusLog } = processing;
  return {
    errors: newestWithin(errors, MAX_CHARS.errors),
    statusLog: newestWithin(statusLog, MAX_CHARS.statusLog),
    refusals: newestWithin(refusals, MAX_CHARS.refusals),
    skippedDueToRecaptcha: newestWithin(skippedDueToRecaptcha, MAX_CHARS.skippedDueToRecaptcha),
    synthesisError: clip(briefingUI.synthesisError),
  };
}

const listOf = (value) => (Array.isArray(value) ? value : []);

/**
 * The store patch that brings a saved run log back. `restoredLog` changes with
 * the lists, so that no render takes the old entries for new ones.
 */
export function withRunLog(state, log) {
  return {
    processing: {
      ...state.processing,
      errors: listOf(log.errors),
      statusLog: listOf(log.statusLog),
    },
    refusals: listOf(log.refusals),
    skippedDueToRecaptcha: listOf(log.skippedDueToRecaptcha),
    briefingUI: { ...state.briefingUI, synthesisError: log.synthesisError ?? null },
    restoredLog: log,
  };
}
