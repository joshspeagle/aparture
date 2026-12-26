// Feedback in the form of the app before 2026-12 that says nothing about the
// reader's taste:
//   - anything given on the results or the briefing of a Dry Run or Minimal
//     Test (`testMode: true`), which reacts to mock model output or to the
//     hard-coded test papers;
//   - filter-override events whose verdicts aren't YES/MAYBE/NO. Only an old
//     dry-run mock ever produced those ("filter said 123").
const FILTER_VERDICTS = ['YES', 'MAYBE', 'NO'];

export function isTestFeedback(event) {
  if (!event) return false;
  if (event.testMode === true) return true;
  return (
    event.type === 'filter-override' &&
    ![event.originalVerdict, event.newVerdict].every((v) => FILTER_VERDICTS.includes(v))
  );
}
