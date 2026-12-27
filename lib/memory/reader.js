// What the reader decides, in the memory folder: the profile, the learned rules
// and the settings.

import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { localDateStr } from '../dates.js';
import { atomicWriteFile } from '../persistence/coldStore.js';
import { NOTE_LABELS } from '../profile/editorialNotes.js';
import {
  FORMAT,
  MemoryFolderError,
  byRunName,
  missingAs,
  readConfig,
  readText,
  requireNamedFolder,
} from './folder.js';

/** The number of papers to read in full in the skill's own setup (rules/memory.md). */
export const FULL_READS = 12;
const HISTORY = 'profile-history';

/** learned.md before the first rule. */
export const EMPTY_RULES = `${Object.values(NOTE_LABELS)
  .map((label) => `## ${label}`)
  .join('\n\n')}\n`;

/** The files that the reader edits in the app, with what each holds at first. */
const EDITABLE = { 'profile.md': '', 'learned.md': EMPTY_RULES };
export const EDITABLE_FILES = Object.keys(EDITABLE);

const writeConfig = (dir, config) =>
  atomicWriteFile(path.join(dir, 'config.json'), `${JSON.stringify(config, null, 2)}\n`);

/** Makes the files of a folder that the skill counts on, and leaves those that are there. */
export async function makeFolder(dir, categories = []) {
  if (!(await requireNamedFolder(dir))) {
    await fs.mkdir(dir, { recursive: true });
    await writeConfig(dir, { format: FORMAT, categories, fullReads: FULL_READS });
  }
  for (const [name, text] of [
    ['learned.md', EMPTY_RULES],
    ['feedback.jsonl', ''],
  ]) {
    await fs.writeFile(path.join(dir, name), text, { flag: 'wx' }).catch((err) => {
      if (err.code !== 'EEXIST') throw err;
    });
  }
}

/** The text of `profile.md` or `learned.md`. */
export const readEditable = async (dir, name) =>
  (await readText(path.join(dir, name))) ?? EDITABLE[name];

/** Copies profile.md to profile-history, under the day and the next free number. */
async function archiveProfile(dir) {
  const history = path.join(dir, HISTORY);
  await fs.mkdir(history, { recursive: true });
  const day = localDateStr();
  for (let number = 1; ; number += 1) {
    const name = number === 1 ? day : `${day}-${number}`;
    try {
      await fs.copyFile(
        path.join(dir, 'profile.md'),
        path.join(history, `${name}.md`),
        constants.COPYFILE_EXCL
      );
      return;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
}

/** Writes `profile.md` or `learned.md`. An earlier profile goes to profile-history. */
export async function writeEditable(dir, name, text) {
  const inFolder = await readText(path.join(dir, name));
  if (name === 'profile.md' && inFolder?.trim()) await archiveProfile(dir);
  await atomicWriteFile(path.join(dir, name), text);
}

/**
 * Saves what the reader wrote in the app.
 *
 * @param {string} dir  the memory folder, which is made when it does not exist
 * @param {'profile.md' | 'learned.md'} name
 * @param {string} text
 * @param {string} before  the text that the reader started from
 * @throws {MemoryFolderError}  when something else changed the file meanwhile
 */
export async function saveEditable(dir, name, text, before) {
  if (!Object.hasOwn(EDITABLE, name)) throw new MemoryFolderError('There is no such file.');
  if (name === 'profile.md' && !text.trim()) {
    throw new MemoryFolderError('Write your research profile first.');
  }
  await makeFolder(dir);
  const now = (await readEditable(dir, name)).trim();
  if (now === text.trim()) return;
  if (now !== before.trim()) {
    throw new MemoryFolderError(
      `${name} has changed since you opened it. Copy your text, reload the page, and make your change again.`
    );
  }
  // Without its headings, learned.md could take no rule.
  await writeEditable(dir, name, text.trim() ? `${text.trim()}\n` : EDITABLE[name]);
}

/**
 * Changes some settings, and keeps the rest of config.json.
 *
 * @param {string} dir  the memory folder, which is made when it does not exist
 * @param {{categories?: string[], fullReads?: number, models?: Object<string, string>}} change
 *   `models` names a model for some of the steps. An empty name brings back the default
 */
export async function saveSettings(dir, { models, ...change }) {
  await makeFolder(dir);
  const config = await readConfig(dir);
  const named = Object.entries({ ...config.models, ...models }).filter(([, model]) => model);
  await writeConfig(dir, {
    ...config,
    ...change,
    ...(models && { models: Object.fromEntries(named) }),
  });
}

/** The names of the earlier profiles, newest first. */
export async function profileHistory(dir) {
  const names = await fs.readdir(path.join(dir, HISTORY)).catch(missingAs([]));
  return names
    .filter((name) => /^\d{4}-\d\d-\d\d(-\d+)?\.md$/.test(name))
    .map((name) => name.slice(0, -3))
    .sort((a, b) => byRunName(b, a));
}

/** The text of an earlier profile. */
export async function readEarlierProfile(dir, name) {
  if (!(await profileHistory(dir)).includes(name)) {
    throw new MemoryFolderError('There is no such profile.');
  }
  return readText(path.join(dir, HISTORY, `${name}.md`));
}
