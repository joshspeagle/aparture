// Saves a finished run in the memory folder, by the rules of FORMAT.md. The
// skill's own version is `save_run` in scripts/memory.py, and
// tests/skill/test_app_run.py checks the result with it.

import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile } from '../persistence/coldStore.js';
import {
  byRunName,
  fileStem,
  missingAs,
  readRun,
  readText,
  MemoryFolderError,
  readConfig,
  withFolderLock,
} from './folder.js';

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
  if (files.includes('run.json')) return Boolean(key) && (await readRun(dir, id))?.key === key;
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
  return withFolderLock(dir, async () => {
    for (let number = 1; ; number++) {
      const id = number === 1 ? day : `${day}-${number}`;
      if (await isFree(dir, id, key)) return id;
    }
  });
}

const notesFile = (dir, paperId) => path.join(dir, 'notes', `${fileStem(paperId)}.md`);

/** The readings of a paper, newest first, each without the "# " of its title. */
async function readingsOf(dir, paperId) {
  const text = ((await readText(notesFile(dir, paperId))) ?? '').trim();
  return text.replace(/^# /, '').split(BETWEEN_READINGS).filter(Boolean);
}

/** The notes on a paper from its newest reading, or null. */
export async function newestReading(dir, paperId) {
  const [newest] = await readingsOf(dir, paperId);
  return newest ? `# ${newest}` : null;
}

/** The lines below the title that can name the run. */
const headerOf = (reading) => reading.split('\n').slice(1, 5);

/** The run that wrote a reading, or null. The title can hold a date too. */
const runOf = (reading) =>
  headerOf(reading)
    .join('\n')
    .match(/(?<![\d-])\d{4}-\d\d-\d\d(?:-\d+)?(?!-?\d)/)?.[0] ?? null;

/**
 * What one run wrote on a paper, without the title and the line below it.
 *
 * @param {string} dir      memory folder path
 * @param {string} paperId  arXiv ID without version
 * @param {string} runId    saved run identifier
 * @returns {Promise<{text: string, read: 'full' | 'part' | 'abstract'} | null>}
 */
export async function readingOf(dir, paperId, runId) {
  const reading = (await readingsOf(dir, paperId)).find((other) => runOf(other) === runId);
  if (!reading) return null;
  const header = headerOf(reading);
  const top = header.findIndex((line) => line.includes(runId)) + 2;
  const readMatch = header.join('\n').match(/\bRead: (full|part|abstract)\b/);
  return {
    text: reading.split('\n').slice(top).join('\n').trim(),
    read: readMatch ? readMatch[1] : 'full',
  };
}

/** Puts notes above the older readings of a paper, in place of an earlier version. */
async function addReading(dir, paperId, text, runId) {
  const readings = (await readingsOf(dir, paperId)).filter((other) => runOf(other) !== runId);
  // An old briefing can come in after newer runs.
  const isOlder = (other) => byRunName(runOf(other) ?? '', runId) < 0;
  const place = readings.findIndex(isOlder);
  readings.splice(place === -1 ? readings.length : place, 0, text.trim().replace(/^# /, ''));
  await atomicWriteFile(notesFile(dir, paperId), `# ${readings.join(BETWEEN_READINGS)}\n`);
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
  return withFolderLock(dir, async () => {
    // The folder can have moved since the run began, and a new one would split the history.
    if (!(await readConfig(dir))) {
      throw new MemoryFolderError(`The memory folder ${dir} is missing, so the run was not saved.`);
    }
    if (!(await isFree(dir, run.run, run.key))) {
      throw new Error(`Another run is saved as ${run.run} in ${dir}.`);
    }
    const runsDir = path.join(dir, 'runs');
    const place = runPlace(dir, run.run);
    await fs.mkdir(runsDir, { recursive: true });
    const existing = await readRun(dir, run.run);
    if (!existing) {
      await fs.rm(place, { recursive: true, force: true });
      try {
        await fs.mkdir(place);
      } catch (err) {
        if (err.code === 'EEXIST') {
          throw new Error(`Another run is saved as ${run.run} in ${dir}.`);
        }
        throw err;
      }
    }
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
  });
}
