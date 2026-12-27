// The change to the profile or the rules that a briefing proposes. The skill's own
// version is `edited` and `apply` in scripts/aparture.py, and
// tests/skill/test_app_reactions.py compares the two.

import path from 'node:path';
import { MemoryFolderError, appendReactions, readObject, readReactions } from './folder.js';
import { EDITABLE_FILES, readEditable, writeEditable } from './reader.js';

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The text of a file with a proposed edit made. An empty `replace` removes the text in `find`.
 *
 * @param {string} before
 * @param {{file: string, find?: string, section?: string, replace: string}} edit
 * @throws {MemoryFolderError}  when the edit does not fit the text
 */
export function edited(before, { file, find, section, replace }) {
  const isRemoval = Boolean(find) && replace?.trim?.() === '';
  if (!isRemoval && !replace?.trim?.()) throw new MemoryFolderError('The edit has no new text.');
  if (find) {
    // A new text that holds the old one would be added a second time.
    if (!isRemoval && replace.includes(find) && before.includes(replace)) {
      throw new MemoryFolderError(`${file} has the new text already.`);
    }
    const parts = before.split(find);
    if (parts.length !== 2) {
      throw new MemoryFolderError(
        `The text to replace stands in ${file} ${parts.length - 1} times, not once.`
      );
    }
    if (!isRemoval) return parts.join(replace);
    const start = parts[0].length + find.length - find.trimStart().length;
    const end = start + find.trim().length;
    const lineStart = before.slice(0, start).lastIndexOf('\n') + 1;
    const lineEnd = before.indexOf('\n', end) + 1 || before.length;
    const isWhole =
      find.trim() &&
      /^[ \t]*([-*][ \t]+)?$/.test(before.slice(lineStart, start)) &&
      !before.slice(end, lineEnd).trim();
    return isWhole ? before.slice(0, lineStart) + before.slice(lineEnd) : parts.join('');
  }
  if (`\n${before}\n`.includes(`\n${replace.trim()}\n`)) {
    throw new MemoryFolderError(`${file} has the new text already.`);
  }
  if (section) {
    const heading = before.match(new RegExp(`^## ${escaped(section)}[ \\t]*$`, 'm'));
    if (!heading) throw new MemoryFolderError(`${file} has no heading "${section}".`);
    const end = heading.index + heading[0].length;
    return `${before.slice(0, end)}\n${replace}${before.slice(end)}`;
  }
  if (file === 'learned.md') throw new MemoryFolderError('A new rule needs a heading.');
  return `${before.trimEnd()}\n\n${replace}\n`;
}

/**
 * Makes the edit of a run's briefing, if the reader accepted it and it is not made yet.
 *
 * @param {string} dir  memory folder path
 * @param {string} run  saved run identifier
 * @returns {Promise<string | null>}  what happened, for the reader
 */
export async function applyAccepted(dir, run) {
  const events = (await readReactions(dir)).filter(
    (event) => event.run === run && event.proposal === 'p1'
  );
  if (events.at(-1)?.decision !== 'accept') return null;
  const briefing = await readObject(path.join(dir, 'runs', run, 'briefing.json'));
  const edit = briefing?.edit;
  if (!edit) return null;
  const name = edit.file === 'learned.md' ? 'your rules' : 'your profile';
  let type = 'proposal-applied';
  let words = `Changed ${name}.`;
  try {
    if (!EDITABLE_FILES.includes(edit.file)) throw new MemoryFolderError('The edit names no file.');
    await writeEditable(dir, edit.file, edited(await readEditable(dir, edit.file), edit));
  } catch (err) {
    if (!(err instanceof MemoryFolderError)) throw err;
    type = 'proposal-stale';
    words = `The edit was not made. ${err.message}`;
  }
  const at = new Date().toISOString();
  await appendReactions(dir, [{ at, run, source: 'app', type, proposal: 'p1' }]);
  return words;
}
