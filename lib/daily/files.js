// The files of a run's folder.

import fs from 'node:fs/promises';
import path from 'node:path';
import { isAbortError } from '../abort.js';
import { missingAs, readText } from '../memory/folder.js';
import { acquireLock, holderOf } from '../memory/lock.js';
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

/** A row of a grades file. The reason for Strength is empty in older files, and for a low Fit. */
export const gradeOf = ([, fit, strength, reason, strengthReason = '']) => ({
  fit,
  strength,
  reason,
  strengthReason,
});

/** The grades that a run folder holds, by paper id. The skill writes the same files. */
export async function readGrades(folder) {
  const names = await fs.readdir(folder).catch(missingAs([]));
  const grades = new Map();
  let lastFile = 0;
  for (const name of names.filter((n) => n.endsWith('.json'))) {
    lastFile = Math.max(lastFile, Number.parseInt(name, 10) || 0);
    const rows = await readJson(path.join(folder, name));
    for (const row of rows) grades.set(row[0], gradeOf(row));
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

/** The file that holds the number of the process at work in a run's folder. */
export const lockOf = (runDir) => path.resolve(runDir, 'lock');

/** Whether a process is working in a run's folder. */
export const isLocked = async (runDir) => (await holderOf(lockOf(runDir))) !== null;

/** Writes this process's number into the lock. One that a stopped process left is taken over. */
const takeLock = (lock, runDir) =>
  acquireLock(lock, {
    wait: false,
    onHeld: (holder, cause) =>
      new Error(
        `Another process${holder ? ` (${holder})` : ''} is working on ${runDir}. If that is wrong, remove the file ${lock}.`,
        { cause }
      ),
  });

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
  const release = await takeLock(lock, runDir);
  const status = (state, more) => writeJson(path.join(runDir, STATUS_FILE), { state, ...more });
  // With what it takes to start the command again.
  const stopped = (message) => status('stopped', { message, goal, latestOnly });
  const stopFile = path.join(runDir, STOP_FILE);
  const stop = new AbortController();
  let timer;
  try {
    await fs.rm(stopFile, { force: true });
    timer = setInterval(
      () =>
        fs.access(stopFile).then(
          () => stop.abort(),
          () => {}
        ),
      STOP_POLL_MS
    );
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
    await release();
  }
}
