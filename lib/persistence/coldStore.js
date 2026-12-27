// Server-side JSON cold storage helpers for runtime folders under reports/.

import os from 'node:os';
import path from 'path';
import fs from 'fs/promises';

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

/** A path with the home folder in place of a leading `~`, which Node does not expand as a shell does. */
export const withHome = (text) => text.replace(/^~(?=$|[/\\])/, os.homedir());

/**
 * Return the path of a subdirectory of the reports folder, such as `'runs'`.
 *
 * @param {string} subdir
 * @returns {string}
 */
export function getColdStoreDir(subdir) {
  const setting = withHome(process.env.APARTURE_REPORTS_DIR ?? '');
  const base = path.resolve(/* turbopackIgnore: true */ setting || 'reports');
  return path.join(base, subdir);
}

/**
 * Validate an entry ID against path-traversal characters.
 *
 * @param {unknown} id
 * @returns {boolean}
 */
export function validateColdId(id) {
  return typeof id === 'string' && ID_PATTERN.test(id);
}

/**
 * Write a file under a unique temporary name and rename it into place, so a
 * reader never sees half of it. The folder must exist.
 *
 * @param {string} filePath
 * @param {string|Buffer} data
 */
export async function atomicWriteFile(filePath, data) {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await fs.writeFile(tmpPath, data);
  await fs.rename(tmpPath, filePath);
}
