// What earlier runs in the memory folder say about papers. The skill's own
// version is `find` and `seen` in scripts/memory.py, and `remembered` in
// scripts/aparture.py.

import path from 'node:path';
import { finishedRuns, readObjects, readReactions, readRun } from './folder.js';
import { timeOf } from './reactions.js';

/** What each reaction takes back. */
export const UNDOES = { unstar: 'star', undismiss: 'dismiss' };
/** The reactions to a paper itself. */
export const MARKS = new Set(['star', 'dismiss', 'already-knew', ...Object.keys(UNDOES)]);

const isAboutPaper = ({ id, type, text, to }) =>
  Boolean(
    id && (MARKS.has(type) || (type === 'comment' && text) || (type === 'verdict-change' && to))
  );

const isPaper = (paper) => typeof paper.id === 'string' && Boolean(paper.title);

export async function readPapers(dir, run) {
  const papers = await readObjects(path.join(dir, 'runs', run, 'papers.jsonl'));
  return papers.filter(isPaper);
}

/** The reactions to each paper that were not undone or repeated, by paper id. */
export function standingReactions(reactions) {
  const found = new Map();
  const sound = reactions.filter(isAboutPaper).sort((a, b) => timeOf(a) - timeOf(b));
  for (const reaction of sound) {
    const { id, type } = reaction;
    let kept = found.get(id) ?? [];
    if (type !== 'comment') kept = kept.filter((other) => other.type !== (UNDOES[type] ?? type));
    if (!UNDOES[type]) kept.push(reaction);
    found.set(id, kept);
  }
  return found;
}

function showReaction({ type, from, to, text, at }) {
  let what = type;
  if (type === 'dismiss' && text) what = `dismiss: "${text}"`;
  if (type === 'verdict-change') what = `changed ${from ?? 'no verdict'} to ${to}`;
  if (type === 'comment') what = `"${text}"`;
  return `${what} on ${at.slice(0, 10)}`;
}

/**
 * The earlier papers that the reader was shown or reacted to, newest first. A
 * paper that was screened out without a reaction says nothing about the reader.
 *
 * @param {string} dir
 * @returns {Promise<{id: string, title: string, abstract: string | null,
 *   line: string, isRated: boolean}[]>}  `line` names the paper, its date and what happened
 *   to it
 */
export async function rememberedPapers(dir) {
  const reactions = standingReactions(await readReactions(dir));
  const newest = new Map();
  for (const run of await finishedRuns(dir)) {
    for (const paper of await readPapers(dir, run)) {
      newest.delete(paper.id); // The order is that of the last run with the paper.
      newest.set(paper.id, { ...paper, date: run.slice(0, 10) });
    }
  }
  return [...newest.values()].reverse().flatMap(({ id, title, abstract, shown, date }) => {
    const marks = reactions.get(id) ?? [];
    if (!shown && marks.length === 0) return [];
    const status = [shown ? 'in a briefing' : 'not in a briefing', ...marks.map(showReaction)];
    const line = `${id} (${date}, ${status.join('; ')}) ${title}`;
    return [{ id, title, abstract, line, isRated: marks.length > 0 }];
  });
}

/** The ids of the papers that runs from `since` (YYYY-MM-DD) on have screened. */
export async function screenedSince(dir, since) {
  const runs = (await finishedRuns(dir)).filter((run) => run.slice(0, 10) >= since);
  const papers = await Promise.all(runs.map((run) => readPapers(dir, run)));
  return new Set(papers.flat().map((paper) => paper.id));
}

/** The newest announcement date that a run covered, or null. */
export async function coveredThrough(dir) {
  const runs = await Promise.all((await finishedRuns(dir)).map((run) => readRun(dir, run)));
  const dates = runs.map((run) => run?.coveredThrough).filter(Boolean);
  return dates.sort().at(-1) ?? null;
}
