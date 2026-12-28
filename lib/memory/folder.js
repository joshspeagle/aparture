// The memory folder that the agent skill reads and writes. Its files are
// described in .claude/skills/aparture/FORMAT.md, and the skill's own code for
// them is .claude/skills/aparture/scripts/memory.py.
//
// Nothing under lib/memory imports a package, because tests/skill runs it from
// a checkout where `npm ci` has not run.

import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync, readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { inTurn } from '../inTurn.js';
import { atomicWriteFile, withHome } from '../persistence/coldStore.js';
import { acquireLock, folderLockPath } from './lock.js';

export const FORMAT = 1;

const RUN_ID = /^\d{4}-\d{2}-\d{2}(-\d+)?$/;

/** A problem with the folder. The message is shown to the reader. */
export class MemoryFolderError extends Error {}

/** The file that names the memory folder of this computer. The skill's memory.py uses it too. */
const placeFile = () =>
  path.join(/* turbopackIgnore: true */ os.homedir(), '.aparture', 'memory-folder');

/**
 * The folder that the reader named once, in the app or to the skill, or null.
 *
 * @throws {MemoryFolderError}  when the file that names it cannot be used
 */
export function savedPlace() {
  let text;
  try {
    text = withHome(readFileSync(placeFile(), 'utf8').trim());
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw new MemoryFolderError(`${placeFile()} cannot be read (${err.code}).`);
  }
  if (!text) return null;
  if (!path.isAbsolute(text)) {
    throw new MemoryFolderError(`${placeFile()} does not hold the whole path of a folder.`);
  }
  return path.resolve(/* turbopackIgnore: true */ text);
}

/**
 * The memory folder. Without a named one, it is the folder inside this repository's copy of the
 * skill, which the skill uses first (`find_place` in memory.py).
 */
export function getMemoryDir() {
  const setting = process.env.APARTURE_MEMORY_DIR;
  if (setting) return path.resolve(/* turbopackIgnore: true */ withHome(setting));
  const inSkill = path.resolve(
    /* turbopackIgnore: true */ '.claude/skills/aparture/aparture-memory'
  );
  const holdsMemory = ['config.json', 'history.tar.gz', 'profile.md', 'feedback.jsonl'].some(
    (name) => existsSync(path.join(/* turbopackIgnore: true */ inSkill, name))
  );
  return (
    savedPlace() ??
    (holdsMemory ? inSkill : path.resolve(/* turbopackIgnore: true */ 'aparture-memory'))
  );
}

/**
 * Names the memory folder for the app and the skill on this computer.
 *
 * @param {string} folder  an absolute path, or one that starts with ~
 * @throws {MemoryFolderError}  when no memory folder is there
 */
export async function savePlace(folder) {
  const dir = withHome(folder.trim());
  if (!path.isAbsolute(dir)) throw new MemoryFolderError('Write the whole path of the folder.');
  if (process.env.APARTURE_MEMORY_DIR && path.resolve(dir) !== getMemoryDir()) {
    throw new MemoryFolderError(
      'APARTURE_MEMORY_DIR in .env.local names the folder of the app. Change it there, and start the app again.'
    );
  }
  if (!(await readConfig(dir))) {
    throw new MemoryFolderError(
      `There is no memory folder at ${dir}. Move or copy yours there first.`
    );
  }
  const file = placeFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await atomicWriteFile(file, `${path.resolve(dir)}\n`);
}

const heldFolders = new AsyncLocalStorage();

async function withProcessLock(dir, work) {
  const lock = folderLockPath(dir);
  const release = await acquireLock(lock, {
    wait: true,
    onHeld: () => new MemoryFolderError(`Another process is writing to ${dir}.`),
  });
  try {
    return await work();
  } finally {
    await release();
  }
}

/** Runs `work` on the folder after every earlier one, across processes, because two at once would write from the same old files. */
export const withFolderLock = (dirOrWork, maybeWork) => {
  const [dir, work] =
    typeof dirOrWork === 'function' ? [getMemoryDir(), dirOrWork] : [dirOrWork, maybeWork];
  const resolved = path.resolve(dir);
  const active = heldFolders.getStore();
  if (active?.has(resolved)) return work();
  const next = new Set(active);
  next.add(resolved);
  return inTurn(`memory:${resolved}`, () =>
    withProcessLock(resolved, () => heldFolders.run(next, work))
  );
};

/** For a read's `catch`: `fallback` when there is no such file or folder, or a file in its place. */
export const missingAs = (fallback) => (err) => {
  if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return fallback;
  throw err;
};

/** A file's text without a byte order mark or Windows line ends, or null when it is missing. */
export async function readText(file) {
  const text = await fs.readFile(file, 'utf8').catch(missingAs(null));
  return text && text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

/**
 * The folder's settings, or null when there is no folder yet.
 *
 * @param {string} dir
 * @throws {MemoryFolderError} When the folder holds something else.
 */
export async function readConfig(dir) {
  const text = await readText(path.join(dir, 'config.json'));
  if (text === null) {
    const files = await fs.readdir(dir).catch(missingAs([]));
    // Hidden files, and what a first copy leaves behind when it is cut off.
    if (files.every((name) => /^\.|\.tmp$/.test(name))) return null;
    throw new MemoryFolderError(`${dir} holds other files and no config.json.`);
  }
  let config;
  try {
    config = JSON.parse(text);
  } catch (err) {
    throw new MemoryFolderError(`config.json in ${dir} is not valid JSON (${err.message}).`);
  }
  if (config?.format !== FORMAT) {
    throw new MemoryFolderError(`${dir} was made by another version of Aparture.`);
  }
  return config;
}

/** Whether the reader named this folder. A file that cannot be used names none. */
export function isNamedFolder(dir) {
  try {
    return path.resolve(dir) === savedPlace();
  } catch (err) {
    if (err instanceof MemoryFolderError) return false;
    throw err;
  }
}

/**
 * Refuses to go on when the reader named the folder and it is not there now. A new
 * one in its place would split their history.
 *
 * @returns {Promise<object | null>}  the settings, or null when there is no folder yet
 * @throws {MemoryFolderError}
 */
export async function requireNamedFolder(dir) {
  const config = await readConfig(dir);
  if (!config && isNamedFolder(dir)) {
    throw new MemoryFolderError(
      `The memory folder ${dir} is missing. Connect its drive, or name its new place under Settings.`
    );
  }
  return config;
}

/** The name of a paper's files, without extension. Old ids hold a slash. */
export const fileStem = (id) => id.replaceAll('/', '_');

/** Puts run names in the order of their dates, and `-10` after `-9`. */
export const byRunName = new Intl.Collator('en', { numeric: true }).compare;

/** The ids of the finished runs, oldest first. */
export async function finishedRuns(dir) {
  const names = await fs.readdir(path.join(dir, 'runs')).catch(missingAs([]));
  const finished = await Promise.all(
    names
      .filter((name) => RUN_ID.test(name))
      .map((name) =>
        fs.access(path.join(dir, 'runs', name, 'run.json')).then(() => name, missingAs(null))
      )
  );
  return finished.filter(Boolean).sort(byRunName);
}

// Returns null for text that is not a JSON object, such as a line cut off by a crash.
function parseObject(text) {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/** The object of a JSON file, or null when it is missing or damaged. */
export const readObject = async (file) => parseObject((await readText(file)) ?? '');

/** The contents of a run's run.json, or null when they are damaged. */
export async function readRun(dir, id) {
  const run = await readObject(path.join(dir, 'runs', id, 'run.json'));
  return run && { ...run, run: id }; // The name of the folder counts, whatever a program wrote.
}

/** The JSON objects of a .jsonl file, one a line, without the damaged lines. */
export async function readObjects(file) {
  const text = (await readText(file)) ?? '';
  return text.split('\n').map(parseObject).filter(Boolean);
}

/** Every reaction in feedback.jsonl, in chronological order. */
export async function readReactions(dir) {
  const reactions = await readObjects(path.join(dir, 'feedback.jsonl'));
  return reactions
    .filter((reaction) => typeof reaction.at === 'string' && !Number.isNaN(Date.parse(reaction.at)))
    .sort(
      (a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)
    );
}

/** Add reactions at the end of feedback.jsonl, below a last line that was cut off. */
export async function appendReactions(dir, reactions) {
  const file = path.join(dir, 'feedback.jsonl');
  const before = (await readText(file)) ?? '';
  const text = reactions.map((reaction) => `${JSON.stringify(reaction)}\n`).join('');
  const lineBreak = text && before && !before.endsWith('\n') ? '\n' : '';
  await fs.appendFile(file, lineBreak + text);
}
