// The briefings in the memory folder as the web app shows them.

import path from 'node:path';
import { finishedRuns, readConfig, readObject, readRun, readText } from '../memory/folder.js';
import { headlineOf, readSavedRun } from '../memory/savedRun.js';
import { builtPages } from './runs.js';
import { buildSavedPage } from './savedPage.js';

/**
 * Every finished run, newest first.
 *
 * @param {string} dir  the memory folder
 * @returns {Promise<{run: string, headline: string, screened: number | null,
 *   spent: number | null}[]>}  `spent` in US dollars, for a run on this computer
 */
export async function listBriefings(dir) {
  const ids = (await finishedRuns(dir)).reverse();
  const built = await builtPages();
  const found = await Promise.all(
    ids.map(async (id) => {
      const run = await readRun(dir, id);
      if (!run) return null;
      const saved = await readObject(path.join(dir, 'runs', id, 'briefing.json'));
      return {
        run: id,
        headline: headlineOf(run, saved),
        screened: run.screened ?? null,
        spent: built.get(run.key)?.spent ?? null,
      };
    })
  );
  return found.filter(Boolean);
}

/**
 * The page of a run: the one that the run built here, or one from what the memory
 * folder keeps, for a run of the skill, of another computer or of an older app.
 *
 * @param {string} dir  memory folder path
 * @param {string} id   saved run identifier
 * @returns {Promise<{html: string, file?: string, spent?: number}>}  `file` holds the page
 */
export async function pageOfBriefing(dir, id) {
  const saved = await readSavedRun(dir, id);
  const built = (await builtPages()).get(saved.run.key);
  const html = built && (await readText(built.file));
  if (html) return { ...built, html };
  const config = await readConfig(dir);
  const pageTemplate = config?.pageTemplate;
  return { html: await buildSavedPage(saved, pageTemplate && path.resolve(dir, pageTemplate)) };
}
