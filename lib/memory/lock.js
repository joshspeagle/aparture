// Zero-dependency filesystem lock helpers shared by lib/memory/folder.js and
// lib/daily/files.js. Nothing under lib/memory imports an npm package because
// tests/skill runs it from a checkout without node_modules.

import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const WRITING_MS = 60_000;
const LOCK_WAIT_MS = 50;
const TAKEOVER_WAIT_MS = 1_000;

// Maps lock path -> unique owner token for locks held by this process.
// A new container can reuse a stopped process's PID, so PID alone cannot prove
// ownership.
const held = new Map();

async function readLockText(lock) {
  try {
    return await fs.readFile(lock, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

function isHeld(lock, pid) {
  if (pid === process.pid) return held.has(lock);
  return isPidAlive(pid);
}

/**
 * The PID holding `lock`, 0 while a fresh lock file is still being written, or
 * null when the lock is absent or its holder is gone.
 */
export async function holderOf(lock) {
  const text = await readLockText(lock);
  if (text === null) return null;
  const pid = Number(text.trim().split(/\s+/)[0]);
  if (Number.isInteger(pid) && pid > 0) return isHeld(lock, pid) ? pid : null;
  const { mtimeMs } = await fs.stat(lock).catch((err) => {
    if (err.code === 'ENOENT') return { mtimeMs: 0 };
    throw err;
  });
  return Date.now() - mtimeMs < WRITING_MS ? 0 : null;
}

/** User-scoped lock directory under os.tmpdir(), keeping absent memory folders uncreated. */
export function folderLockPath(dir) {
  const uid = typeof process.getuid === 'function' ? process.getuid() : 'default';
  const key = createHash('sha256').update(path.resolve(dir)).digest('hex').slice(0, 16);
  return path.join(os.tmpdir(), `aparture-locks-${uid}`, `${key}.lock`);
}

function makeToken() {
  return `${process.pid} ${randomBytes(8).toString('hex')}`;
}

async function releaseIfOwned(lock, token) {
  const text = await readLockText(lock);
  if (text !== null && text.trim() === token) {
    await fs.rm(lock, { force: true });
  }
}

async function unlinkStale(file) {
  const stale = `${file}.stale.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}`;
  await fs.rename(file, stale).catch((err) => {
    if (err.code !== 'ENOENT') throw err;
  });
  await fs.rm(stale, { force: true });
}

/**
 * Removes `lock` only after re-checking `holderOf(lock)` under an exclusive
 * takeover guard file, preventing a contender from renaming a live lock that
 * replaced a dead one between read and rename.
 */
async function takeOverStale(lock) {
  const guard = `${lock}.takeover`;
  const guardToken = makeToken();
  const deadline = Date.now() + TAKEOVER_WAIT_MS;
  let acquired = false;
  while (true) {
    try {
      await fs.writeFile(guard, guardToken, { flag: 'wx' });
      acquired = true;
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      const guardHolder = await holderOf(guard);
      if (guardHolder === null) {
        await unlinkStale(guard);
        continue;
      }
      if (Date.now() >= deadline) return false;
      await new Promise((resolve) => setTimeout(resolve, LOCK_WAIT_MS));
    }
  }
  try {
    if ((await holderOf(lock)) === null) {
      await unlinkStale(lock);
      return true;
    }
    return false;
  } finally {
    if (acquired) await releaseIfOwned(guard, guardToken);
  }
}

/**
 * Acquires `lock` exclusively and returns an async release function that only
 * removes `lock` if this call's owner token is still present.
 */
export async function acquireLock(
  lock,
  { wait = false, timeoutMs = 10_000, waitMs = LOCK_WAIT_MS, onHeld } = {}
) {
  await fs.mkdir(path.dirname(lock), { recursive: true, mode: 0o700 });
  const token = makeToken();
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try {
      await fs.writeFile(lock, token, { flag: 'wx' });
      held.set(lock, token);
      return async () => {
        held.delete(lock);
        await releaseIfOwned(lock, token);
      };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      const holder = await holderOf(lock);
      if (holder === null) {
        await takeOverStale(lock);
        continue;
      }
      if (!wait || Date.now() >= deadline) {
        throw onHeld ? onHeld(holder, err) : err;
      }
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}
