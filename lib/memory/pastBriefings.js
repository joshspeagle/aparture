// Brings the briefings that the app before 2026-12 saved in reports/briefings into
// the memory folder, as loaded runs (FORMAT.md). The old files stay as they are.

import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeArxivId } from '../arxiv/ids.js';
import { getColdStoreDir } from '../persistence/coldStore.js';
import {
  appendReactions,
  finishedRuns,
  missingAs,
  readObject,
  readReactions,
  readRun,
} from './folder.js';
import { freeRunId, saveRun } from './saveRun.js';

const MAX_AUTHORS = 30;
const UNCHECKED =
  'Written by a model that read the paper. Its claims were not checked against the paper, and some notes of this kind contained errors.';

const oneLine = (text) => (typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '');

function authorList(authors) {
  const names = (Array.isArray(authors) ? authors : [])
    .map((author) => author?.name ?? author)
    .filter((name) => typeof name === 'string');
  return names.length > MAX_AUTHORS ? [...names.slice(0, MAX_AUTHORS), 'et al.'] : names;
}

function gradesOf({ adjustedScore, relevanceScore, finalScore }) {
  const abstract = adjustedScore ?? relevanceScore;
  if (abstract == null && finalScore == null) return null;
  return {
    scale: 'single-2026',
    ...(abstract != null && { abstract }),
    ...(finalScore != null && { full: finalScore }),
  };
}

function reasonOf(paper) {
  const reason = oneLine(paper.scoreJustification || paper.filterJustification);
  if (!paper.scoreAdjustment || !paper.adjustmentReason) return reason;
  const { initialScore, adjustedScore, adjustmentReason } = paper;
  return `${reason} Adjusted from ${initialScore} to ${adjustedScore}: ${oneLine(adjustmentReason)}`;
}

const wasChanged = ({ originalVerdict, filterVerdict }) =>
  originalVerdict != null && originalVerdict !== filterVerdict;

/** The line of papers.jsonl for a paper that the app saved. */
function paperLine(id, paper, { isRead, isShown }) {
  const verdict = paper.filterVerdict ?? null;
  return {
    id,
    title: oneLine(paper.title),
    authors: authorList(paper.authors),
    categories: paper.categories ?? [],
    abstract: verdict !== 'NO' || wasChanged(paper) ? oneLine(paper.abstract) || null : null,
    verdict,
    grades: gradesOf(paper),
    summary: oneLine(paper.filterSummary),
    reason: reasonOf(paper),
    read: isRead,
    shown: isShown,
  };
}

/**
 * Every paper of a briefing, with what each step saved about it, by id. A briefing
 * that was saved without its archive has its own papers alone.
 */
function mergedPapers({ briefing, pipelineArchive }, session) {
  const { filterResults, scoredPapers, finalRanking } = pipelineArchive ?? {};
  const papers = new Map();
  const pools = [
    briefing.papers.map(({ arxivId, title }) => ({ arxivId, title })),
    session?.results?.scoredPapers,
    ...['yes', 'maybe', 'no'].map((bucket) => filterResults?.[bucket]),
    scoredPapers,
    finalRanking,
  ];
  for (const paper of pools.flatMap((pool) => pool ?? [])) {
    const id = normalizeArxivId(paper.arxivId ?? paper.id);
    if (id) papers.set(id, { ...papers.get(id), ...paper });
  }
  return papers;
}

function noteOn(saved, { id, title }, run) {
  const under = (key) => saved[key]?.[id]?.trim?.();
  const summary = under('quickSummariesById');
  const report = under('fullReportsById')?.replace(/^#(?=#* )/gm, '##');
  const body = [summary && `## Short summary\n\n${summary}`, report].filter(Boolean).join('\n\n');
  if (!body) return null;
  const model = run.models.reading ?? 'not saved';
  return `# ${title}\n\narXiv:${id}. Run ${run.run}, model ${model}. ${UNCHECKED}\n\n${body}`;
}

/** What the old app did not save about a run. */
function gapsOf(screened, papers) {
  const ungraded = papers.filter(({ grades, verdict }) => !grades && verdict !== 'NO').length;
  const missing = (screened ?? 0) - papers.length;
  return [
    ...(ungraded > 0
      ? [`The grades of ${ungraded} papers that passed the filter were not saved.`]
      : []),
    ...(missing > 0 ? [`${missing} screened papers were not saved.`] : []),
  ];
}

/** What tells which session a briefing came from. Damaged entries count for nothing. */
const idsOf = (ranking) =>
  (Array.isArray(ranking) ? ranking : [])
    .map((paper) => normalizeArxivId(paper?.arxivId ?? paper?.id))
    .sort()
    .join(' ');

/** The run, its papers, its notes and the changes to the filter's verdicts. */
function loadedRun(saved, session, source, id) {
  const made = saved.generationMetadata ?? {};
  const shown = new Set(saved.briefing.papers.map((paper) => normalizeArxivId(paper.arxivId)));
  const old = mergedPapers(saved, session);
  const papers = [...old].map(([paperId, paper]) =>
    paperLine(paperId, paper, {
      isRead: Boolean(paper.deepAnalysis ?? saved.fullReportsById?.[paperId]),
      isShown: shown.has(paperId),
    })
  );
  const counts = Object.values(made.filterVerdictCounts ?? {});
  const screened = counts.reduce((sum, count) => sum + count, 0) || null;
  const run = {
    run: id,
    key: source,
    form: 'loaded',
    screened,
    coveredThrough: null,
    categories: made.categories ?? [],
    models: {
      filter: made.filterModel ?? null,
      grading: made.scoringModel ?? null,
      reading: made.pdfModel ?? null,
      writing: made.briefingModel ?? null,
    },
    gaps: gapsOf(screened, papers),
    source,
  };
  const read = papers.filter((paper) => paper.read);
  const notes = new Map(
    read.map((paper) => [paper.id, noteOn(saved, paper, run)]).filter(([, note]) => note)
  );
  const briefing = {
    format: 'app-2026',
    briefing: saved.briefing,
    check: made.hallucinationCheck ?? null,
  };
  const at = new Date(saved.timestamp ?? `${saved.date}T12:00:00Z`).toISOString();
  const changes = [...old]
    .filter(([, paper]) => wasChanged(paper) && paper.filterVerdict)
    .map(([paperId, paper]) => ({
      at,
      atIsLate: true,
      run: id,
      source: 'app',
      type: 'verdict-change',
      id: paperId,
      from: paper.originalVerdict,
      to: paper.filterVerdict,
    }));
  return { run, parts: { papers, notes, briefing }, changes };
}

const listFolder = async (name) =>
  (await fs.readdir(getColdStoreDir(name)).catch(missingAs([]))).filter((file) =>
    file.endsWith('.json')
  );
const readFiles = (name, files) =>
  Promise.all(
    files.map(async (file) => [file, await readObject(path.join(getColdStoreDir(name), file))])
  );

/** Whether a file holds a briefing, and not one of a test run. */
function isBriefing(saved) {
  const { testMode, minimalTest } = saved?.generationMetadata ?? {};
  const isTest = testMode || minimalTest || saved?.testRun;
  return /^\d{4}-\d\d-\d\d$/.test(saved?.date) && Array.isArray(saved.briefing?.papers) && !isTest;
}

const sourceOf = (file) => `reports/briefings/${file}`;

/** The files of reports/briefings that are not in the memory folder, with what they hold. */
async function readNewFiles(dir) {
  const runs = await Promise.all((await finishedRuns(dir)).map((id) => readRun(dir, id)));
  const known = new Set(runs.map((run) => run?.source));
  const files = await listFolder('briefings');
  return readFiles(
    'briefings',
    files.filter((file) => !known.has(sourceOf(file)))
  );
}

/** How many briefings of reports/briefings are not in the memory folder. */
export const countPastBriefings = async (dir) =>
  (await readNewFiles(dir)).filter(([, saved]) => isBriefing(saved)).length;

/**
 * @param {string} dir  the memory folder, which has to exist
 * @param {object[]} [unsaved]  briefings that a browser kept because the old app could
 *   not write them to reports/briefings. Each is named as if it had
 * @returns {Promise<{added: number, unread: string[]}>}  `unread` names the files that
 *   could not be read. Briefings of test runs and those loaded before are left out
 */
export async function loadPastBriefings(dir, unsaved = []) {
  const files = await readNewFiles(dir);
  let unread = files.filter(([, saved]) => !saved?.briefing).map(([file]) => file);
  const onDisk = new Set(await listFolder('briefings'));
  const runs = await Promise.all((await finishedRuns(dir)).map((id) => readRun(dir, id)));
  const isLoaded = (file) => runs.some((run) => run?.source === sourceOf(file));
  const fromBrowser = unsaved
    .map((saved) => [`${saved?.id}.json`, saved])
    .filter(([file]) => (!onDisk.has(file) || unread.includes(file)) && !isLoaded(file));
  const wanted = [...files, ...fromBrowser]
    .filter(([, saved]) => isBriefing(saved))
    .sort(([, a], [, b]) => a.timestamp - b.timestamp);
  if (wanted.length === 0) return { added: 0, unread };

  // A session holds the grades of the papers that did not reach the briefing.
  const sessions = new Map(
    (await readFiles('sessions', await listFolder('sessions'))).map(([, session]) => [
      idsOf(session?.results?.finalRanking),
      session,
    ])
  );
  sessions.delete('');
  const saidBefore = await readReactions(dir);
  let added = 0;
  for (const [file, saved] of wanted) {
    const source = sourceOf(file);
    const session = sessions.get(idsOf(saved.pipelineArchive?.finalRanking));
    const id = await freeRunId(dir, saved.date, source);
    let loaded;
    try {
      loaded = loadedRun(saved, session, source, id);
    } catch {
      unread.push(file); // One damaged file must not keep the others out.
      continue;
    }
    const { run, parts, changes } = loaded;
    await saveRun(dir, run, parts);
    added += 1;
    unread = unread.filter((name) => name !== file); // The browser's copy was whole.
    const isNew = (change) =>
      !saidBefore.some((other) =>
        ['type', 'id', 'from', 'to'].every((name) => other[name] === change[name])
      );
    const fresh = changes.filter(isNew);
    await appendReactions(dir, fresh);
    saidBefore.push(...fresh);
  }
  return { added, unread };
}
