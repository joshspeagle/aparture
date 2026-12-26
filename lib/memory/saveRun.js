// Saves a finished run in the memory folder, by the rules of FORMAT.md. The
// skill's own version is `save_run` in scripts/memory.py, and
// tests/skill/test_app_run.py checks the result with it.

import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile } from '../persistence/coldStore.js';
import { fileStem, missingAs, readRun, readText } from './folder.js';

// How long an unfinished run may still belong to a program that is working.
const UNFINISHED_MS = 6 * 3600_000;
// Between two readings of one paper. Each reading starts with a title.
const BETWEEN_READINGS = '\n\n---\n\n# ';

// Holds the key of a run that is being saved, so that it can go on after a stop.
const KEY_FILE = 'unfinished';

const runPlace = (dir, id) => path.join(dir, 'runs', id);

/** Whether the run `id` can be written by the program that holds `key`. */
async function isFree(dir, id, key) {
  const place = runPlace(dir, id);
  const files = await fs.readdir(place, { recursive: true }).catch(missingAs(null));
  if (!files) return true;
  if (files.includes('run.json')) return (await readRun(dir, id))?.key === key;
  if (files.includes(KEY_FILE) && (await readText(path.join(place, KEY_FILE))) === key) return true;
  const times = await Promise.all(
    ['', ...files].map((name) =>
      fs.stat(path.join(place, name)).then(({ mtimeMs }) => mtimeMs, missingAs(0))
    )
  );
  return Date.now() - Math.max(...times) >= UNFINISHED_MS;
}

/** The first of DAY, DAY-2, DAY-3 that a run can be saved under. */
export async function freeRunId(dir, day, key) {
  for (let number = 1; ; number++) {
    const id = number === 1 ? day : `${day}-${number}`;
    if (await isFree(dir, id, key)) return id;
  }
}

/** The notes on a paper from its newest reading, or null. */
export async function newestReading(dir, paperId) {
  const text = await readText(path.join(dir, 'notes', `${fileStem(paperId)}.md`));
  return text?.trim().split(BETWEEN_READINGS)[0] ?? null;
}

/** Whether a run wrote a reading, by the lines below its title. */
function isFrom(reading, runId) {
  const header = reading.split('\n').slice(1, 5).join('\n');
  return new RegExp(`(?<![\\d-])${runId}(?!-?\\d)`).test(header);
}

/** Puts notes above the older readings of a paper, in place of an earlier version. */
async function addReading(dir, paperId, text, runId) {
  const file = path.join(dir, 'notes', `${fileStem(paperId)}.md`);
  const older = ((await readText(file)) ?? '').trim().replace(/^# /, '');
  const kept = older.split(BETWEEN_READINGS).filter((r) => r && !isFrom(r, runId));
  await atomicWriteFile(file, `${[text.trim(), ...kept].join(BETWEEN_READINGS)}\n`);
}

/**
 * @param {string} dir  the memory folder
 * @param {Object} run  the contents of run.json, with a `key`
 * @param {Object} parts
 * @param {Object[]} parts.papers  the lines of papers.jsonl
 * @param {Map<string, string>} parts.notes  notes by paper id, each with a title line
 * @param {Object} parts.briefing  the contents of briefing.json
 * @throws When another run has the id, or may still be using it.
 */
export async function saveRun(dir, run, { papers, notes, briefing }) {
  if (!(await isFree(dir, run.run, run.key))) {
    throw new Error(`Another run is saved as ${run.run} in ${dir}.`);
  }
  const place = runPlace(dir, run.run);
  if (!(await readRun(dir, run.run))) await fs.rm(place, { recursive: true, force: true });
  await fs.mkdir(place, { recursive: true });
  await atomicWriteFile(path.join(place, KEY_FILE), run.key);
  await fs.mkdir(path.join(dir, 'notes'), { recursive: true });

  const write = (name, value) =>
    atomicWriteFile(path.join(place, name), `${JSON.stringify(value, null, 2)}\n`);
  const lines = papers.map((paper) => `${JSON.stringify(paper)}\n`).join('');
  await atomicWriteFile(path.join(place, 'papers.jsonl'), lines);
  await write('briefing.json', { format: 'briefing-2', ...briefing });
  for (const [id, text] of notes) await addReading(dir, id, text, run.run);
  await write('run.json', run); // Last, because a run without this file did not finish.
  await fs.rm(path.join(place, KEY_FILE), { force: true });
}
