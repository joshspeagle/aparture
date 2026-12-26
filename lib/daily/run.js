// The first half of a daily run: fetch the new papers, grade them, and choose
// the ones to read in full. The run's folder has the layout of the skill's, and
// holds every step's result, so that running it again goes on after a stop.

import path from 'node:path';
import { readConfig, readText } from '../memory/folder.js';
import { rememberedPapers } from '../memory/papers.js';
import { createRecall } from '../memory/recall.js';
import { NOTES_HEADING } from '../profile/editorialNotes.js';
import { chooseModels, openModels } from './askModel.js';
import { choosePapers } from './choose.js';
import { fetchNew } from './fetchNew.js';
import { readJson, withRunLock, writeJson } from './files.js';
import { gradePapers, readGrades } from './grade.js';

const DEFAULT_FULL_READS = 12;

// What the later steps and the memory folder need of a harvested paper.
const FIELDS = ['id', 'title', 'authors', 'abstract', 'categories', 'comments', 'license'];
const savedPaper = (paper) => Object.fromEntries(FIELDS.map((name) => [name, paper[name] ?? null]));

/**
 * The profile, then the reader's rules on choosing papers as learned.md has
 * them. Only the sections for the briefing and the podcast are left out.
 */
export function readerText(profile, learned) {
  const rules = (learned ?? '')
    .split(/^(?=## )/m)
    .filter((section) => !/^## (Writing|Podcast)\b/i.test(section))
    .join('')
    .replace(/^##? .*\n?/gm, '')
    .trim();
  return rules ? `${profile.trim()}\n\n${NOTES_HEADING}\n${rules}` : profile.trim();
}

/**
 * @param {Object} options
 * @param {string} options.memoryDir
 * @param {string} options.runDir
 * @param {number} options.limit  US dollars for the whole run
 * @param {boolean} [options.latestOnly]  cover the newest announcement alone
 * @param {Date} [options.now]  an earlier time leaves out what was announced since
 * @param {(line: string) => void} [options.log]
 * @returns {Promise<null | {day: Object, choice: Object, grades: Map<string, Object>}>}
 *   null when there are no new papers. `choice` is what RUN/choice.json holds.
 */
export const chooseToday = (options) => withRunLock(options.runDir, () => choose(options));

async function choose({ memoryDir, runDir, limit, latestOnly, now, log = () => {} }) {
  const config = await readConfig(memoryDir);
  const profile = await readText(path.join(memoryDir, 'profile.md'));
  if (!config || !profile?.trim()) {
    throw new Error(
      `${memoryDir} holds no profile. Copy yours from the app, under "Memory folder" in Settings.`
    );
  }
  const papersFile = path.join(runDir, 'papers', '01.json');
  const gradesDir = path.join(runDir, 'grades');
  const choiceFile = path.join(runDir, 'choice.json');
  let day = await readJson(papersFile);
  if (day && day.source !== 'app') {
    throw new Error(`The agent skill made ${runDir}. Name another folder with --run.`);
  }
  const earlierChoice = await readJson(choiceFile);
  if (day && earlierChoice) {
    log(`${runDir} is finished already. For another run, name a new folder with --run.`);
    return { day, choice: earlierChoice, grades: (await readGrades(gradesDir)).grades };
  }

  // Before the harvest, because that takes minutes and a missing key ends the run.
  const models = chooseModels(config.models);
  const { ask, spent, isPriced } = await openModels({
    usageFile: path.join(runDir, 'usage.json'),
    limit,
    log,
  });
  if (day) {
    log(`Going on with the ${day.papers.length} papers in ${runDir}.`);
  } else {
    const found = await fetchNew(memoryDir, config.categories, { now, latestOnly, log });
    if (found.papers.length === 0) {
      found.gaps.forEach((gap) => log(gap));
      return null;
    }
    day = {
      source: 'app',
      ...found,
      categories: config.categories,
      papers: found.papers.map(savedPaper),
    };
    await writeJson(papersFile, day);
  }

  const learned = await readText(path.join(memoryDir, 'learned.md'));
  const shared = {
    ask,
    reader: readerText(profile, learned),
    recall: createRecall(await rememberedPapers(memoryDir)),
    seed: day.through ?? '',
    log,
  };
  const { grades, ungraded } = await gradePapers(day.papers, {
    ...shared,
    model: models.grading,
    folder: gradesDir,
  });
  const { order, read, isRanked } = await choosePapers(day.papers, grades, {
    ...shared,
    model: models.ranking,
    fullReads: config.fullReads ?? DEFAULT_FULL_READS,
  });

  const gaps = [...day.gaps];
  if (ungraded.length > 0) {
    gaps.push(`Papers without a grade: ${ungraded.map(({ id }) => id).join(', ')}.`);
  }
  if (!isRanked) gaps.push('The best papers are in the order of their grades.');
  if (!isPriced()) log('A model has no known price, so its calls are not in the cost.');
  const choice = { order, read, ungraded, models, spent: spent(), gaps };
  await writeJson(choiceFile, choice);
  return { day, choice, grades };
}
