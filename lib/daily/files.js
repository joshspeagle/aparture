// The files of a run's folder.

import fs from 'node:fs/promises';
import path from 'node:path';
import { readText } from '../memory/folder.js';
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

// The locks that this process holds. A new container gives its first process the
// number that the stopped one had, so the number alone does not say whose it is.
const held = new Set();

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
 * Keep other processes out of a run's folder while `work` runs, because two of
 * them would both pay for the same grades. A lock that a stopped process left is
 * taken over.
 */
export async function withRunLock(runDir, work) {
  const lock = path.resolve(runDir, 'lock');
  await fs.mkdir(runDir, { recursive: true });
  const take = () => fs.writeFile(lock, String(process.pid), { flag: 'wx' });
  try {
    await take();
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    const holder = Number(await readText(lock));
    // An empty lock belongs to a process that is writing its number.
    if (!holder || isHeld(lock, holder)) {
      throw new Error(
        `Another process${holder ? ` (${holder})` : ''} is working on ${runDir}. If that is wrong, remove the file ${lock}.`,
        { cause: err }
      );
    }
    await fs.rm(lock, { force: true });
    await take();
  }
  held.add(lock);
  try {
    return await work();
  } finally {
    held.delete(lock);
    await fs.rm(lock, { force: true });
  }
}
