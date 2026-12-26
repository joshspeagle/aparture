// The files of a run's folder.

import fs from 'node:fs/promises';
import path from 'node:path';
import { isAbortError } from '../abort.js';
import { missingAs, readText } from '../memory/folder.js';
import { atomicWriteFile } from '../persistence/coldStore.js';

/** The contents of a file, or null when it is missing. */
export async function readJson(file) {
  const text = await readText(file);
  return text === null ? null : JSON.parse(text);
}

export async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await atomicWriteFile(file, `${JSON.stringify(value, null, 1)}\n`);
}

/** The grades that a run folder holds, by paper id. The skill writes the same files. */
export async function readGrades(folder) {
  const names = await fs.readdir(folder).catch(missingAs([]));
  const grades = new Map();
  let lastFile = 0;
  for (const name of names.filter((n) => n.endsWith('.json'))) {
    lastFile = Math.max(lastFile, Number.parseInt(name, 10) || 0);
    const rows = await readJson(path.join(folder, name));
    for (const [id, fit, strength, reason] of rows) grades.set(id, { fit, strength, reason });
  }
  return { grades, lastFile };
}

/** What a run has printed, for the web app. */
export const LOG_FILE = 'log.txt';
/** How the last command in the folder ended: `{ state, message, goal, latestOnly }`. */
export const STATUS_FILE = 'status.json';
/** Asks the run to stop. */
export const STOP_FILE = 'stop';
const STOP_POLL_MS = 500;

// The locks that this process holds. A new container gives its first process the
// number that the stopped one had, so the number alone does not say whose it is.
const held = new Set();
const WRITING_MS = 60_000;

function isHeld(lock, pid) {
  if (pid === process.pid) return held.has(lock);
  try {
    process.kill(pid, 0); // Signal 0 asks whether the process is there.
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/**
 * The process that holds a lock, 0 while it is still writing its number, or null
 * when there is no lock or its process is gone.
 */
async function holderOf(lock) {
  const text = await readText(lock);
  if (text === null) return null;
  const holder = Number(text);
  if (holder) return isHeld(lock, holder) ? holder : null;
  const { mtimeMs } = await fs.stat(lock).catch(missingAs({ mtimeMs: 0 }));
  return Date.now() - mtimeMs < WRITING_MS ? 0 : null;
}

/** The file that holds the number of the process at work in a run's folder. */
export const lockOf = (runDir) => path.resolve(runDir, 'lock');

/** Whether a process is working in a run's folder. */
export const isLocked = async (runDir) => (await holderOf(lockOf(runDir))) !== null;

/** Writes this process's number into the lock. One that a stopped process left is taken over. */
async function takeLock(lock, runDir) {
  const take = () => fs.writeFile(lock, String(process.pid), { flag: 'wx' });
  try {
    await take();
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    const holder = await holderOf(lock);
    if (holder !== null) {
      throw new Error(
        `Another process${holder ? ` (${holder})` : ''} is working on ${runDir}. If that is wrong, remove the file ${lock}.`,
        { cause: err }
      );
    }
    await fs.rm(lock, { force: true });
    await take();
  }
  held.add(lock);
}

/**
 * Keep other processes out of a run's folder while `work` runs, because two of
 * them would both pay for the same grades. Afterwards status.json says how the
 * work ended.
 *
 * @param {{runDir: string, latestOnly?: boolean}} options  see `chooseToday` in run.js
 * @param {'chosen' | 'finished'} goal  the state that the work leads to. The state is
 *   `empty` for a result of null, and `stopped` after an error
 * @param {(signal: AbortSignal) => Promise<any>} work  gets a signal that fires once the
 *   reader has asked the run to stop
 */
export async function withRunLock({ runDir, latestOnly }, goal, work) {
  const lock = lockOf(runDir);
  await fs.mkdir(runDir, { recursive: true });
  await takeLock(lock, runDir);
  const status = (state, more) => writeJson(path.join(runDir, STATUS_FILE), { state, ...more });
  // With what it takes to start the command again.
  const stopped = (message) => status('stopped', { message, goal, latestOnly });
  const stopFile = path.join(runDir, STOP_FILE);
  const stop = new AbortController();
  const timer = setInterval(
    () =>
      fs.access(stopFile).then(
        () => stop.abort(),
        () => {}
      ),
    STOP_POLL_MS
  );
  try {
    await fs.rm(stopFile, { force: true });
    // What a process that is killed leaves behind.
    await stopped('It ended without a message.');
    const result = await work(stop.signal);
    await status(result === null ? 'empty' : goal);
    return result;
  } catch (cause) {
    const error = isAbortError(cause) ? new Error('You stopped the run.', { cause }) : cause;
    await stopped(error.message);
    throw error;
  } finally {
    clearInterval(timer);
    held.delete(lock);
    await fs.rm(lock, { force: true });
  }
}
