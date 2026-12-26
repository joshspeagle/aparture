// Episodes on disk: reports/episodes/<id>/episode.wav beside episode.json,
// where <id> is the id of the briefing the episode covers. Until an episode is
// finished, script.json holds its checked script and parts/ what has been
// voiced, so a reload or a failed request never pays for them again. Like key
// figures, episodes are removed only by hand. Server-only.

import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, getColdStoreDir, validateColdId } from '../persistence/coldStore.js';

export function episodeDir(id) {
  return validateColdId(id) ? path.join(getColdStoreDir('episodes'), id) : null;
}

const partFile = (id, key, ext) => path.join(episodeDir(id), 'parts', `${key}.${ext}`);

async function write(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await atomicWriteFile(file, data);
}

async function readOrNull(file, encoding) {
  try {
    return await fs.readFile(file, encoding);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

async function readJson(id, name) {
  const json = await readOrNull(path.join(episodeDir(id), name), 'utf8');
  return json ? JSON.parse(json) : null;
}

const remove = (id, name) =>
  fs.rm(path.join(episodeDir(id), name), { recursive: true, force: true });

// One queue per episode, on globalThis so that a dev-server reload of this
// module keeps it. Without it, two requests for one chapter would both be
// billed, and one could delete the chapters another is joining.
const queues = (globalThis.__apartureEpisodeQueues ??= new Map());

/** Run `work` after everything already queued for this episode. */
export async function withEpisodeLock(id, work) {
  const previous = queues.get(id);
  const run = (async () => {
    await previous?.catch(() => {});
    return work();
  })();
  queues.set(id, run);
  try {
    return await run;
  } finally {
    if (queues.get(id) === run) queues.delete(id);
  }
}

/** Keep a checked script until it is voiced. */
export const saveScript = (id, prepared) =>
  write(path.join(episodeDir(id), 'script.json'), JSON.stringify(prepared, null, 2));

/** Keep a new script, then drop the chapters voiced from the one before it. */
export async function replaceScript(id, prepared) {
  await saveScript(id, prepared);
  await remove(id, 'parts');
}

export const readScript = (id) => readJson(id, 'script.json');

/** Save the audio of one request. The JSON goes last: its presence means "done". */
export async function savePart(id, key, wav, usage) {
  await write(partFile(id, key, 'wav'), wav);
  await write(partFile(id, key, 'json'), JSON.stringify(usage));
}

/** @returns {Promise<{tokensIn: number, tokensOut: number, characters?: number} | null>} */
export const readPartUsage = (id, key) => readJson(id, path.join('parts', `${key}.json`));

export const readPartWav = (id, key) => fs.readFile(partFile(id, key, 'wav'));

/** Save the joined episode, then drop the script and chapters it came from. */
export async function saveEpisode(id, wav, meta) {
  const dir = episodeDir(id);
  await write(path.join(dir, 'episode.wav'), wav);
  await write(path.join(dir, 'episode.json'), JSON.stringify(meta, null, 2));
  await remove(id, 'script.json');
  await remove(id, 'parts');
}

export const readEpisode = (id) => readJson(id, 'episode.json');

export const readEpisodeWav = (id) => readOrNull(path.join(episodeDir(id), 'episode.wav'));
