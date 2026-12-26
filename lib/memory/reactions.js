// Turns the app's feedback events (hooks/useFeedback.js) into the reactions of
// the memory folder's feedback.jsonl.

import { normalizeArxivId } from '../arxiv/ids.js';
import { isTestFeedback } from '../profile/feedbackStatus.js';

const TAKES_BACK = { star: 'unstar', dismiss: 'undismiss' };
const MARKS = new Set(Object.entries(TAKES_BACK).flat());

/** When the reader reacted, in milliseconds. */
export const timeOf = (reaction) => Date.parse(reaction.at);

// What a note was written about, for the field `about`.
function subjectOf(scope) {
  if (scope?.kind === 'bucket') {
    return `the papers that the filter marked ${String(scope.bucket).toUpperCase()}`;
  }
  return scope?.kind === 'score-review' ? 'the scores before the full reads' : 'the whole run';
}

function fieldsOf(event) {
  const id = normalizeArxivId(event.arxivId);
  switch (event.type) {
    case 'star':
    case 'dismiss':
      return { type: event.type, id };
    case 'filter-override':
      return { type: 'verdict-change', id, from: event.originalVerdict, to: event.newVerdict };
    case 'paper-comment':
      return { type: 'comment', id, text: event.text };
    case 'general-comment':
      return { type: 'comment', text: event.text };
    case 'scoped-feedback':
      return { type: 'comment', text: event.text, about: subjectOf(event.scope) };
    case 'answer':
      return { type: 'answer', question: event.question, answer: event.answer };
    default:
      return null;
  }
}

/**
 * One feedback event as a reaction, or null for test feedback and for events
 * that lack something the format requires.
 *
 * @param {object} event
 * @param {string|null} run  the folder's run that the event belongs to
 */
export function toReaction(event, run) {
  const time = new Date(event?.editedAt ?? event?.timestamp ?? NaN);
  if (Number.isNaN(time.getTime()) || isTestFeedback(event)) return null;
  const fields = fieldsOf(event);
  if (!fields || Object.values(fields).some((value) => !value)) return null;
  return { at: time.toISOString(), run, source: 'app', ...fields };
}

// A reaction of a loaded run can have a later time than the app recorded,
// because it got the time of its briefing (`atIsLate`).
function isSame(reaction, saved) {
  const fields = ['type', 'id', 'text', 'about', 'from', 'to', 'question', 'answer'];
  return (
    fields.every((name) => reaction[name] === saved[name]) &&
    (timeOf(reaction) === timeOf(saved) ||
      (saved.atIsLate === true && timeOf(reaction) < timeOf(saved)))
  );
}

/**
 * The lines that bring one reaction into the folder: none when the folder
 * already has it, or has a newer star or dismissal of the paper. A star or
 * dismissal that replaces the other one takes that one back first.
 *
 * @param {object} reaction
 * @param {object[]} saved  the folder's reactions
 */
export function linesFor(reaction, saved) {
  if (!TAKES_BACK[reaction.type]) {
    return saved.some((other) => isSame(reaction, other)) ? [] : [reaction];
  }
  const last = saved
    .filter((other) => other.id === reaction.id && MARKS.has(other.type))
    .sort((a, b) => timeOf(a) - timeOf(b))
    .at(-1);
  if (last && (last.type === reaction.type || timeOf(last) > timeOf(reaction))) return [];
  const undo = TAKES_BACK[last?.type];
  return undo ? [{ ...reaction, type: undo }, reaction] : [reaction];
}
