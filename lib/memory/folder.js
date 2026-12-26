// The memory folder that the agent skill reads and writes. Its files are
// described in .claude/skills/aparture/FORMAT.md, and the skill's own code for
// them is .claude/skills/aparture/scripts/memory.py.
//
// Nothing under lib/memory imports a package, because tests/skill runs it from
// a checkout where `npm ci` has not run.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const FORMAT = 1;

const RUN_ID = /^\d{4}-\d{2}-\d{2}(-\d+)?$/;

/** A problem with the folder. The message is shown to the reader. */
export class MemoryFolderError extends Error {}

export function getMemoryDir() {
  // `.env.local` does not expand ~ as a shell does.
  const setting = process.env.APARTURE_MEMORY_DIR?.replace(/^~(?=$|[/\\])/, os.homedir());
  return path.resolve(/* turbopackIgnore: true */ setting || 'aparture-memory');
}

/** Run `work` after every earlier one, because two at once would both write from the same old files. */
export function withFolderLock(work) {
  // On globalThis because Next may give each route its own copy of this module.
  const run = (globalThis.__apartureMemoryQueue ?? Promise.resolve()).then(work);
  globalThis.__apartureMemoryQueue = run.catch(() => {});
  return run;
}

/** For a read's `catch`: `fallback` when there is no such file or folder. */
export const missingAs = (fallback) => (err) => {
  if (err.code === 'ENOENT') return fallback;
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

/** The name of a paper's files, without extension. Old ids hold a slash. */
export const fileStem = (id) => id.replaceAll('/', '_');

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
  return finished.filter(Boolean).sort(new Intl.Collator('en', { numeric: true }).compare);
}

// Returns null for text that is not a JSON object, such as a line cut off by a crash.
function parseObject(text) {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

/** The contents of a run's run.json, or null when they are damaged. */
export async function readRun(dir, id) {
  return parseObject(await readText(path.join(dir, 'runs', id, 'run.json')));
}

/** The JSON objects of a .jsonl file, one a line, without the damaged lines. */
export async function readObjects(file) {
  const text = (await readText(file)) ?? '';
  return text.split('\n').map(parseObject).filter(Boolean);
}

/** Every reaction in feedback.jsonl, in file order. */
export async function readReactions(dir) {
  const reactions = await readObjects(path.join(dir, 'feedback.jsonl'));
  return reactions.filter((reaction) => !Number.isNaN(Date.parse(reaction.at)));
}

/** Add reactions at the end of feedback.jsonl, below a last line that was cut off. */
export async function appendReactions(dir, reactions) {
  const file = path.join(dir, 'feedback.jsonl');
  const before = (await readText(file)) ?? '';
  const text = reactions.map((reaction) => `${JSON.stringify(reaction)}\n`).join('');
  const lineBreak = text && before && !before.endsWith('\n') ? '\n' : '';
  await fs.appendFile(file, lineBreak + text);
}

/** What the app shows about the folder. */
export async function describeFolder(dir) {
  if (!(await readConfig(dir))) return { dir, exists: false };
  const [profile, runs, reactions] = await Promise.all([
    readText(path.join(dir, 'profile.md')),
    finishedRuns(dir),
    readReactions(dir),
  ]);
  return {
    dir,
    exists: true,
    profile: profile ?? '',
    runs: runs.length,
    newestRun: runs.at(-1) ?? null,
    reactions: reactions.length,
  };
}
