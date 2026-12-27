// Saves what the reader pressed on a briefing's page. The page gives its reactions
// as text, which a chat can read too. The skill's own version is `react` in
// scripts/aparture.py, and tests/skill/test_app_reactions.py compares the two.

import { applyAccepted } from './edits.js';
import { MemoryFolderError, appendReactions, finishedRuns, readReactions } from './folder.js';
import { MARKS, UNDOES, standingReactions } from './papers.js';

const ACTIONS = {
  star: 'star',
  skip: 'dismiss',
  knew: 'already-knew',
  unstar: 'unstar',
  unskip: 'undismiss',
};
// A star takes back an earlier skip of the same paper, and a skip an earlier star.
const TAKES_BACK = { star: 'undismiss', dismiss: 'unstar' };
const SAID = { comment: 'text', answer: 'answer', 'proposal-decision': 'decision' };

function readLine(line) {
  const note = line.match(/^note: (.+)$/);
  if (note) return [{ type: 'comment', text: note[1] }];
  const paper = line.match(
    /^(star|skip|knew|unstar|unskip|note|read) \d+ \(([^()\s]+)\)(?:: (.+))?$/
  );
  if (paper) {
    const [, action, id] = paper;
    if (action === 'note' && !paper[3]) return null;
    const words = action === 'read' ? 'Asked to have this paper read in full.' : paper[3];
    // The reason belongs to the skip, so that both are taken back together.
    if (action === 'skip' && words) return [{ type: ACTIONS[action], id, text: words }];
    return [
      ...(ACTIONS[action] ? [{ type: ACTIONS[action], id }] : []),
      ...(words ? [{ type: 'comment', id, text: words }] : []),
    ];
  }
  const edit = line.match(/^(accept|decline)\b.*?\bthe profile edit\b[:.]? ?(.*)$/i);
  if (edit) {
    const decision = edit[1].toLowerCase();
    const text = edit[2] && { text: edit[2] };
    return [{ type: 'proposal-decision', proposal: 'p1', decision, ...text }];
  }
  const answer = line.match(/^answer to "(.+)": (.+)$/);
  return answer && [{ type: 'answer', question: answer[1], answer: answer[2] }];
}

/** The run that the text names, its reactions, and the lines that could not be read. */
function readPageText(text) {
  const start = text.match(/aparture briefing of \d{4}-\d\d-\d\d, run (\d{4}-\d\d-\d\d(?:-\d+)?)/);
  if (!start) throw new MemoryFolderError('The reactions do not name their briefing.');
  const lines = text
    .slice(start.index + start[0].length)
    .replace(/^:/, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const read = lines.map(readLine);
  return {
    run: start[1],
    reactions: read.filter(Boolean).flat(),
    unread: lines.filter((_, i) => !read[i]),
  };
}

/**
 * What to add to the folder for one reaction: nothing when it already holds,
 * because a page sends its whole state each time.
 */
function linesFor(reaction, saved) {
  const { type } = reaction;
  if (MARKS.has(type)) {
    const marks = standingReactions(saved).get(reaction.id) ?? [];
    const standing = new Set(marks.map((mark) => mark.type));
    if (UNDOES[type]) return standing.has(UNDOES[type]) ? [reaction] : [];
    // A skip with a new reason replaces the one before. In older folders the reason
    // is a comment, so the texts of all marks are compared.
    const isSaid = !reaction.text || marks.some(({ text }) => text === reaction.text);
    if (standing.has(type) && isSaid) return [];
    const undo = TAKES_BACK[type];
    return standing.has(UNDOES[undo])
      ? [{ ...reaction, type: undo, text: undefined }, reaction]
      : [reaction];
  }
  const about = ['type', 'run', 'id', 'question', 'proposal'];
  let same = saved.filter((other) => about.every((name) => other[name] === reaction[name]));
  if (type !== 'comment') same = same.slice(-1); // The latest answer or decision counts.
  return same.some((other) => other[SAID[type]] === reaction[SAID[type]]) ? [] : [reaction];
}

/**
 * Saves the reactions, and makes the edit that the reader accepted.
 *
 * @param {string} dir  the memory folder
 * @param {string} text  from the page
 * @returns {Promise<{added: number, notNew: number, unread: string[], edit: string | null}>}
 *   `edit` says what became of an edit that was just accepted
 */
export async function saveFromPage(dir, text) {
  const { run, reactions, unread } = readPageText(text);
  if (!(await finishedRuns(dir)).includes(run)) {
    throw new MemoryFolderError(`${dir} holds no run ${run}.`);
  }
  const saved = await readReactions(dir);
  const at = new Date().toISOString();
  const lines = [];
  let added = 0;
  for (const reaction of reactions) {
    const more = linesFor({ at, run, source: 'page', ...reaction }, [...saved, ...lines]);
    lines.push(...more);
    if (more.length > 0) added++;
  }
  await appendReactions(dir, lines);
  const edit = await applyAccepted(dir, run);
  return { added, notNew: reactions.length - added, unread, edit };
}
