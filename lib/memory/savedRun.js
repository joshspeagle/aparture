// A finished run read back from the memory folder, whoever made it. Briefings that
// an earlier app saved take the form of new ones, so that the page and the podcast
// need to know one form.

import path from 'node:path';
import { normalizeArxivId } from '../arxiv/ids.js';
import { MemoryFolderError, finishedRuns, readObject, readRun } from './folder.js';
import { readPapers } from './papers.js';
import { readingOf } from './saveRun.js';

/** Whether a briefing has the form that FORMAT.md describes. */
const isCurrent = (briefing) => briefing?.format === 'briefing-2';

/** The themes of a briefing of 2026. A paper outside every theme gets one at the end. */
function themesOf2026({ themes = [], papers = [] }) {
  const byId = new Map(papers.map((paper) => [normalizeArxivId(paper.arxivId), paper]));
  const entry = ({ arxivId, title, onelinePitch, whyMatters }) => ({
    id: normalizeArxivId(arxivId),
    short: title,
    pitch: onelinePitch ?? '',
    text: whyMatters ?? '',
  });
  const placed = new Set();
  const isNew = (id) => byId.has(id) && !placed.has(id) && Boolean(placed.add(id));
  const found = themes.map(({ title, argument, paperIds = [] }) => ({
    title: title ?? 'Papers',
    intro: argument ?? '',
    papers: paperIds
      .map(normalizeArxivId)
      .filter(isNew)
      .map((id) => entry(byId.get(id))),
  }));
  const others = [...byId.keys()].filter(isNew);
  return [
    ...found.filter((theme) => theme.papers.length > 0),
    ...(others.length > 0
      ? [{ title: 'Other papers', intro: '', papers: others.map((id) => entry(byId.get(id))) }]
      : []),
  ];
}

/** A report that kept no text of its own, as the list of its papers. */
function listOf(run, papers) {
  const grade = ({ grades }) => grades?.full ?? grades?.abstract ?? 0;
  const shown = papers.filter((paper) => paper.shown).sort((a, b) => grade(b) - grade(a));
  return {
    headline: `Report of ${run.run.slice(0, 10)}`,
    lede: 'This run was loaded from an earlier report. Its papers follow with the notes that the report held.',
    themes: [
      {
        title: 'Papers of this report',
        intro: '',
        papers: shown.map(({ id, title, reason }) => ({
          id,
          short: title,
          pitch: reason,
          text: '',
        })),
      },
    ],
  };
}

/** What the app's own check of an old briefing said, as a remark on the run. */
function remarksOn(check) {
  const claims = check?.flaggedClaims?.length ?? 0;
  if (claims === 0) return [];
  return [`A check of this briefing could not confirm ${claims} of its claims.`];
}

function currentForm(run, saved, papers) {
  if (isCurrent(saved)) return saved;
  const old = saved?.briefing;
  const briefing = old
    ? {
        headline: headlineOf(run, saved),
        lede: old.executiveSummary ?? '',
        themes: themesOf2026(old),
      }
    : listOf(run, papers);
  return { ...briefing, gaps: [...(run.gaps ?? []), ...remarksOn(saved?.check)] };
}

/** The headline of a run's briefing, or for an old one the title of its first theme. */
export function headlineOf(run, saved) {
  if (isCurrent(saved)) return saved.headline;
  return saved?.briefing?.themes?.[0]?.title ?? `Report of ${run.run.slice(0, 10)}`;
}

/**
 * @param {string} dir  the memory folder
 * @param {string} id  of the run
 * @returns {Promise<{run: Object, papers: Map<string, Object>, briefing: Object,
 *   readings: Map<string, {text: string, read: 'full' | 'part' | 'abstract'}>}>}
 *   `readings` holds the notes that this run wrote on the papers of its themes
 * @throws {MemoryFolderError}
 */
export async function readSavedRun(dir, id) {
  const run = (await finishedRuns(dir)).includes(id) ? await readRun(dir, id) : null;
  if (!run) throw new MemoryFolderError(`${dir} holds no run ${id}.`);
  const lines = await readPapers(dir, id);
  const saved = await readObject(path.join(dir, 'runs', id, 'briefing.json'));
  const papers = new Map(lines.map((paper) => [paper.id, paper]));
  const full = currentForm(run, saved, lines);
  const isKnown = ({ id: paperId }) => papers.has(paperId);
  const briefing = {
    ...full,
    themes: full.themes.map((theme) => ({ ...theme, papers: theme.papers.filter(isKnown) })),
    also: (full.also ?? []).filter(isKnown),
    missed: (full.missed ?? []).filter(isKnown),
  };
  const readings = new Map();
  for (const paper of briefing.themes.flatMap((theme) => theme.papers)) {
    const reading = await readingOf(dir, paper.id, id);
    if (reading) readings.set(paper.id, reading);
  }
  return { run, papers, briefing, readings };
}
