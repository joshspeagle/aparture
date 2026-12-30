// The first half of a daily run: fetch the new papers, grade them, and choose
// the ones to read in full. brief.js is the second half. The run's folder has the
// layout of the skill's, and holds every step's result, so that running it again
// goes on after a stop.

import path from 'node:path';
import { readText, requireNamedFolder } from '../memory/folder.js';
import { coveredThrough, rememberedPapers } from '../memory/papers.js';
import { createRecall } from '../memory/recall.js';
import { NOTES_HEADING, NOTE_LABELS } from '../profile/editorialNotes.js';
import { chooseModels, openModels } from './askModel.js';
import { choosePapers } from './choose.js';
import { fetchNew } from './fetchNew.js';
import { readGrades, readJson, withRunLock, writeJson } from './files.js';
import { gradePapers } from './grade.js';
import { isOwn, readAuthorNames } from './papers.js';

const DEFAULT_FULL_READS = 12;

// What the later steps and the memory folder need of a harvested paper.
const FIELDS = ['id', 'title', 'authors', 'abstract', 'categories', 'comments', 'license'];
const savedPaper = (paper) => Object.fromEntries(FIELDS.map((name) => [name, paper[name] ?? null]));

/**
 * The profile, then the reader's rules as learned.md has them, without the
 * sections for other steps.
 *
 * @param {string} profile
 * @param {string | null} learned
 * @param {'Selection' | 'Writing' | 'Podcast'} [step]
 */
export function readerText(profile, learned, step = 'Selection') {
  const others = Object.values(NOTE_LABELS).filter((name) => name !== step);
  const isForOthers = new RegExp(`^## (${others.join('|')})\\b`, 'i');
  const rules = (learned ?? '')
    .split(/^(?=## )/m)
    .filter((section) => !isForOthers.test(section))
    .join('')
    .replace(/^##? .*\n?/gm, '')
    .trim();
  return rules ? `${profile.trim()}\n\n${NOTES_HEADING}\n${rules}` : profile.trim();
}

/**
 * What both halves of a run work with.
 *
 * @param {Object} options  see `chooseToday`
 * @param {AbortSignal} signal  see `withRunLock`
 * @param {string[]} [steps]  the steps that need a model, all by default
 */
export async function openRun({ memoryDir, runDir, limit, log = () => {} }, signal, steps) {
  const config = await requireNamedFolder(memoryDir);
  const profile = await readText(path.join(memoryDir, 'profile.md'));
  if (!config || !profile?.trim()) {
    throw new Error(`${memoryDir} holds no profile. Write yours on the Profile page of the app.`);
  }
  const learned = await readText(path.join(memoryDir, 'learned.md'));
  const remembered = await rememberedPapers(memoryDir);
  let opened;
  return {
    memoryDir,
    runDir,
    config,
    log,
    signal,
    profile: { text: profile.trim(), rules: learned?.trim() ?? '' },
    readerFor: (step) => readerText(profile, learned, step),
    remembered,
    recall: createRecall(remembered),
    // Only when a model is needed, because a finished run needs no key.
    models: () =>
      (opened ??= (async () => ({
        names: chooseModels(config.models, steps),
        ...(await openModels({ usageFile: path.join(runDir, 'usage.json'), limit, signal, log })),
      }))()),
  };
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
export const chooseToday = (options) =>
  withRunLock(options, 'chosen', async (signal) =>
    choose(await openRun(options, signal, ['grading', 'ranking']), options)
  );

/** `chooseToday` inside a run that is open already. */
export async function choose(run, { latestOnly, now }) {
  const { memoryDir, runDir, config, log } = run;
  const authorNames = readAuthorNames(config); // Before the harvest, because that takes minutes.
  const papersFile = path.join(runDir, 'papers', '01.json');
  const gradesDir = path.join(runDir, 'grades');
  const choiceFile = path.join(runDir, 'choice.json');
  let day = await readJson(papersFile);
  if (day && day.source !== 'app') {
    throw new Error(`The agent skill made ${runDir}. Name another folder with --run.`);
  }
  // Saved in a folder that is behind the one it began with, the run would hide the days between.
  if (day?.covered && ((await coveredThrough(memoryDir)) ?? '') < day.covered) {
    throw new Error(
      `The run in ${runDir} began with a memory folder that was read up to ${day.covered}, and ${memoryDir} is behind that. Use the first folder to finish it, or begin another run with --run and a new folder.`
    );
  }
  const earlierChoice = await readJson(choiceFile);
  if (day && earlierChoice) {
    log(`The papers in ${path.basename(runDir)} are chosen already.`);
    return { day, choice: earlierChoice, grades: (await readGrades(gradesDir)).grades };
  }

  // Before the harvest, because that takes minutes and a missing key ends the run.
  const { names, ask, spent } = await run.models();
  if (day) {
    log(`Going on with the ${day.papers.length} papers in ${runDir}.`);
  } else {
    const found = await fetchNew(memoryDir, config.categories, {
      now,
      latestOnly,
      signal: run.signal,
      log,
    });
    if (found.papers.length === 0) {
      found.gaps.forEach((gap) => log(gap));
      return null;
    }
    day = {
      source: 'app',
      ...found,
      categories: config.categories,
      papers: found.papers.map((paper) => ({
        ...savedPaper(paper),
        ...(isOwn(paper, authorNames) && { own: true }),
      })),
    };
    await writeJson(papersFile, day);
  }

  const shared = {
    ask,
    reader: run.readerFor('Selection'),
    recall: run.recall,
    seed: day.through ?? '',
    log,
  };
  const { grades, ungraded } = await gradePapers(day.papers, {
    ...shared,
    model: names.grading,
    folder: gradesDir,
  });
  const { order, read, isRanked } = await choosePapers(day.papers, grades, {
    ...shared,
    model: names.ranking,
    fullReads: config.fullReads ?? DEFAULT_FULL_READS,
  });

  const gaps = [...day.gaps];
  if (ungraded.length > 0) {
    gaps.push(`Papers without a grade: ${ungraded.map(({ id }) => id).join(', ')}.`);
  }
  if (!isRanked) gaps.push('The best papers are in the order of their grades.');
  const { grading, ranking } = names;
  const choice = { order, read, ungraded, models: { grading, ranking }, spent: spent(), gaps };
  await writeJson(choiceFile, choice);
  return { day, choice, grades };
}
