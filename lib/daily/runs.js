// The runs of `choose` and `brief` as the web app shows and starts them. A run is
// a process of its own, so it goes on when the tab or the server closes, and a run
// that a schedule started looks the same.

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { sleep } from '../analyzer/rateLimit.js';
import { localDateStr } from '../dates.js';
import { inTurn } from '../inTurn.js';
import { byRunName, missingAs, readText } from '../memory/folder.js';
import { getColdStoreDir, validateColdId } from '../persistence/coldStore.js';
import {
  LOG_FILE,
  STATUS_FILE,
  STOP_FILE,
  isLocked,
  lockOf,
  readGrades,
  readJson,
  writeJson,
} from './files.js';

const NO_CHOICE = 'This run has not chosen its papers yet.';
const LISTED = 60;
const LOG_LINES = 6;
const POLL_MS = 100;
const START_MS = 20_000; // Loading the code can take seconds on a slow disk.

/** A problem that the reader can solve. The message is shown to them. */
export class RunError extends Error {}

function folderOf(name) {
  if (!validateColdId(name)) throw new RunError('There is no such run.');
  return path.join(getColdStoreDir('runs'), name);
}

const isActive = ({ state }) => state === 'running' || state === 'stopping';

/**
 * One run, or null when the folder holds none.
 *
 * - `running`, or `stopping` once the reader has asked for that. `lock` is the file
 *   that says so
 * - `finished`: the page is built and the run is saved
 * - `chosen`: `choose` ended, and `brief` can go on from its choice
 * - `empty`: there were no new papers
 * - `stopped`: `message` says why, `goal` is the state that the run was to end in, and
 *   `latestOnly` is how it was started
 */
async function describeRun(name) {
  const dir = folderOf(name);
  // Before the status, which a run writes ahead of giving up its folder.
  const isRunning = await isLocked(dir);
  const status = await readJson(path.join(dir, STATUS_FILE));
  const log = await readText(path.join(dir, LOG_FILE));
  const run = await readJson(path.join(dir, 'run.json'));
  // Another program, such as the agent skill, made the folder.
  if (!isRunning && !status && log === null && !run?.page) return null;
  const lines = (log ?? '').trim().split('\n').slice(-LOG_LINES);
  if (isRunning) {
    const isStopping = (await readText(path.join(dir, STOP_FILE))) !== null;
    return { name, state: isStopping ? 'stopping' : 'running', lines, lock: lockOf(dir) };
  }
  if (run?.page) {
    const { headline } = (await readJson(path.join(dir, 'briefing.json'))) ?? {};
    const file = pageOf(dir, run);
    return { name, state: 'finished', run: run.run, headline, spent: run.spent, file };
  }
  const described = { name, state: 'stopped', goal: 'finished', ...status, lines };
  // `choose` can run once more on a folder that has a draft already.
  const hasDraft = status?.state === 'chosen' && (await readText(draftOf(dir))) !== null;
  return hasDraft ? { ...described, state: 'stopped' } : described;
}

const draftOf = (dir) => path.join(dir, 'draft.json');

// By its name, because the folder can have moved since the page was built.
const pageOf = (dir, { run }) => path.join(dir, `aparture-${run}.html`);

/** `describeRun`, for a list that one damaged folder must not hide. */
const describeAny = (name) =>
  describeRun(name).catch((error) =>
    error.code === 'ENOTDIR'
      ? null
      : { name, state: 'stopped', message: error.message, goal: 'finished', lines: [] }
  );

const isDated = (name) => /^\d{4}-\d\d-\d\d/.test(name);

/** The runs in `reports/runs`, newest first, and then those with a name of their own. */
export async function listRuns() {
  const names = await fs.readdir(getColdStoreDir('runs')).catch(missingAs([]));
  const runs = await Promise.all(
    names
      .filter(validateColdId)
      .sort((a, b) => isDated(b) - isDated(a) || byRunName(b, a))
      .slice(0, LISTED)
      .map(describeAny)
  );
  return runs.filter(Boolean);
}

/** The first of TODAY, TODAY-2, TODAY-3 whose folder holds no papers yet. */
async function newRunName() {
  const today = localDateStr();
  for (let number = 1; ; number++) {
    const name = number === 1 ? today : `${today}-${number}`;
    const papers = path.join(folderOf(name), 'papers');
    if (await fs.access(papers).then(() => false, missingAs(true))) return name;
  }
}

/** When a run last wrote its status, or null. */
const statusTime = (dir) =>
  fs.stat(path.join(dir, STATUS_FILE)).then(({ mtimeMs }) => mtimeMs, missingAs(null));

/** Waits until the process has taken its folder, or has ended. `before` is the earlier `statusTime`. */
async function hasBegun(child, dir, before) {
  let ended = null;
  child.once('error', (error) => (ended = error));
  child.once(
    'exit',
    (code) =>
      (ended ??= new RunError(`The run ended right after its start, with exit code ${code}.`))
  );
  for (let waited = 0; waited < START_MS; waited += POLL_MS) {
    if ((await statusTime(dir)) !== before) return;
    if (
      (await isLocked(dir)) &&
      (await readJson(path.join(dir, STATUS_FILE)))?.message === 'It ended without a message.'
    ) {
      return;
    }
    if (ended) throw ended;
    await sleep(POLL_MS);
  }
  throw new RunError('The run did not start in time. Reload the page to see whether it did.');
}

/**
 * Starts a run, or goes on with one.
 *
 * @param {Object} options
 * @param {'choose' | 'brief'} options.command
 * @param {string} [options.name]  the run to go on with
 * @param {number} options.limit  US dollars
 * @param {boolean} [options.latestOnly]
 * @param {string[]} [options.read]  replaces the papers to read in full
 * @returns {Promise<string>}  its name
 */
export const startRun = (options) => inTurn('runs', () => start(options));

async function start({ command, name, limit, latestOnly, read }) {
  const active = (await listRuns()).find(isActive);
  if (active) {
    throw new RunError(
      `The run ${active.name} is still going. If that is wrong, remove the file ${active.lock}.`
    );
  }
  if (name && !(await describeRun(name))) throw new RunError('There is no such run.');
  const runName = name ?? (await newRunName());
  const dir = folderOf(runName);
  if (read) await changeChoice(dir, read);
  const before = await statusTime(dir);
  const args = ['bin/aparture.mjs', command, '--run', dir, '--limit', String(limit)];
  if (latestOnly) args.push('--latest');
  const child = spawn(/* turbopackIgnore: true */ process.execPath, args, {
    cwd: process.cwd(),
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
  await hasBegun(child, dir, before);
  return runName;
}

/** Asks a run to stop. Its open model calls end first, and it keeps what it has. */
export async function stopRun(name) {
  const dir = folderOf(name);
  if (await isLocked(dir)) await fs.writeFile(path.join(dir, STOP_FILE), '');
}

/** The ranked papers of a run, and which of them are to be read in full. */
export async function readChoice(name) {
  const dir = folderOf(name);
  const choice = await readJson(path.join(dir, 'choice.json'));
  if (!choice) throw new RunError(NO_CHOICE);
  const day = await readJson(path.join(dir, 'papers', '01.json'));
  const { grades } = await readGrades(path.join(dir, 'grades'));
  const titles = new Map(day.papers.map(({ id, title }) => [id, title]));
  return choice.order.map((id) => ({
    id,
    title: titles.get(id),
    ...grades.get(id),
    isChosen: choice.read.includes(id),
  }));
}

/** Replaces the papers to read in full, until the briefing is written from them. */
async function changeChoice(dir, ids) {
  const file = path.join(dir, 'choice.json');
  const choice = await readJson(file);
  if (!choice) throw new RunError(NO_CHOICE);
  if ((await readText(draftOf(dir))) !== null) {
    throw new RunError('The briefing is already written from the earlier choice.');
  }
  await writeJson(file, { ...choice, read: choice.order.filter((id) => ids.includes(id)) });
}

/** The pages that runs built on this computer, with what each run cost, by the run's key. */
export async function builtPages() {
  const root = getColdStoreDir('runs');
  const built = new Map();
  for (const name of (await fs.readdir(root).catch(missingAs([]))).filter(validateColdId)) {
    const dir = path.join(root, name);
    const run = await readJson(path.join(dir, 'run.json')).catch(() => null);
    if (run?.page && run.key) built.set(run.key, { file: pageOf(dir, run), spent: run.spent });
  }
  return built;
}
