// The second half of a daily run: read the chosen papers in full, write the
// briefing, have it checked, build its page, and save the run in the memory
// folder. Every step saves its result in the run's folder.

import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { shiftIsoDate } from '../arxiv/window.js';
import { freeRunId, newestReading, saveRun } from '../memory/saveRun.js';
import { estimateTokens } from '../llm/tokenBudget.js';
import { atomicWriteFile } from '../persistence/coldStore.js';
import { openArxivPages } from './arxivPages.js';
import { link } from './briefing.js';
import { SHORTLIST_MIN_FIT } from './choose.js';
import { readJson, withRunLock, writeJson } from './files.js';
import { buildPage } from './page.js';
import { readPapers, savePaperTexts } from './read.js';
import { choose, openRun } from './run.js';
import { suggestChange } from './suggest.js';
import { openWriter, OWN_LINE, writingCalls } from './write.js';

const EARLIER_PAPERS = 3;
const MAX_EARLIER_CHARS = 6_000;
const OTHERS = 20; // The papers for "Also worth knowing" and "Nearly made it".
const MAX_AUTHORS = 30;

/** Reads the chosen papers, and says what could not be read. */
async function readChosen(run, chosen, { related, earlier }, get) {
  if (chosen.length === 0) return { texts: new Map(), notes: new Map(), gaps: [] };
  const { runDir, log } = run;
  // First, because the downloads take minutes and a missing key ends the run.
  const { names, ask, callsLeft } = await run.models();
  const { texts, unreached } = await savePaperTexts(chosen, path.join(runDir, 'text'), {
    get,
    log,
  });
  if (unreached.length > texts.size) {
    throw new Error(
      `arXiv gave the text of ${texts.size} of ${chosen.length} papers and could not be reached ` +
        'for the others, so the run stops here. Run it again later to go on.'
    );
  }
  const withText = chosen.filter(({ id }) => texts.has(id));
  const past = [...related.values()]
    .flat()
    .map(({ id }) => earlier.get(id) ?? '')
    .join('\n');
  const held = writingCalls(withText.length, estimateTokens({ text: past }), names).filter(
    ({ canBeLeftOut }) => !canBeLeftOut
  );
  const { notes, failed, unpaid } = await readPapers(withText, texts, {
    folder: path.join(runDir, 'notes'),
    ask,
    callsLeft: (requests) => callsLeft(requests, held),
    model: names.reading,
    reader: run.readerFor('Selection'),
    log,
  });
  // One paper alone can be one that the model declines, and the next run would meet it again.
  if (failed.length > Math.max(notes.size, 1)) {
    throw new Error(
      `${names.reading} wrote no usable notes on ${failed.length} of ${withText.length} papers, so ` +
        'the run stops here. Run it again to go on, or name another `reading` model in config.json.'
    );
  }
  const without = chosen
    .map(({ id }) => id)
    .filter((id) => !texts.has(id) && !unreached.includes(id));
  const unquoted = [...notes].filter(([, note]) => !note.isQuoted).map(([id]) => id);
  const gaps = [
    [without, 'arXiv has no readable text of'],
    [unreached, 'arXiv could not be reached for the text of'],
    [failed, 'The model wrote no notes on'],
    [unpaid, 'The spending limit left out the full read of'],
    [unquoted, 'No quote from the paper could be checked for'],
  ].flatMap(([ids, what]) => (ids.length > 0 ? [`${what} ${ids.map(link).join(', ')}.`] : []));
  return { texts, notes, gaps };
}

/** The earlier papers closest to each of these papers, and the notes on them. */
async function findEarlier({ memoryDir, recall }, papers) {
  const related = new Map(
    papers.map((paper) => [paper.id, recall(paper, EARLIER_PAPERS).map((found) => found.paper)])
  );
  const earlier = new Map();
  for (const { id } of [...related.values()].flat()) {
    const notes = earlier.has(id) ? null : await newestReading(memoryDir, id);
    if (notes) earlier.set(id, notes.slice(0, MAX_EARLIER_CHARS));
  }
  return { related, earlier };
}

const quietDay = (count, own) => ({
  headline: 'No new paper matched your profile',
  lede: `Aparture screened ${count} papers, and none${own.length > 0 ? ' by others' : ''} had a Fit of ${SHORTLIST_MIN_FIT} or higher. The list below gives the reason for each.`,
  themes: [],
  also: own.map(({ id }) => ({ id, line: OWN_LINE })),
  missed: [],
});

/**
 * Everything that the briefing is written from. Once there is a draft, it is what
 * the draft was written from, because a paper that is read later has no place in it.
 */
async function gather(run, { day, choice, grades }, draft, get) {
  const papers = new Map(day.papers.map((paper) => [paper.id, paper]));
  const wanted = (draft?.read ?? choice.read).map((id) => papers.get(id));
  const { related, earlier } = draft
    ? { related: new Map(draft.related), earlier: new Map(draft.earlier) }
    : await findEarlier(run, wanted);
  const { texts, notes, gaps } = await readChosen(run, wanted, { related, earlier }, get);
  const read = wanted.filter(({ id }) => notes.has(id));
  const others = choice.order.filter((id) => !notes.has(id)).slice(0, OTHERS);
  const own = day.papers.filter((paper) => paper.own && grades.has(paper.id));
  const remembered = run.remembered.map(({ id }) => id);
  return {
    read,
    others: [...own, ...others.map((id) => papers.get(id))],
    grades,
    related,
    material: { papers, notes, texts, earlier, remembered },
    pageMinutes: run.config.pageMinutes,
    gaps: draft?.readingGaps ?? gaps,
  };
}

/** Writes and checks the briefing. RUN/draft.json holds it after each step. */
async function writeBriefing(run, input, draft, save) {
  if (draft?.step === 'corrected') return { briefing: draft.briefing, gaps: draft.gaps };
  const own = input.others.filter((paper) => paper.own);
  if (input.read.length + input.others.length === own.length) {
    return { briefing: quietDay(input.material.papers.size, own), gaps: [] };
  }
  const { names, ask } = await run.models();
  const { log } = run;
  const reader = run.readerFor('Writing');
  const writer = await openWriter({ ask, models: names, reader, input, log });
  let { briefing, found } = draft ?? {};
  if (!briefing) {
    log('Writing the briefing.');
    briefing = await writer.write();
    await save({ step: 'written', briefing });
  }
  if (!found) {
    log('Checking the briefing.');
    found = await writer.review(briefing);
    await save({ step: 'reviewed', briefing, found });
  }
  const corrected = await writer.correct(briefing, found, {
    keep: (state) => save({ step: 'reviewed', briefing, found, correcting: state }),
    state: draft?.correcting,
  });
  await save({ step: 'corrected', ...corrected });
  return corrected;
}

/** The parts that `saveRun` takes. */
function runRecord({ id, key, day, grades, material, briefing, models, remembered }) {
  const { papers, notes } = material;
  const shown = new Set(briefing.themes.flatMap((theme) => theme.papers.map((paper) => paper.id)));
  const rated = remembered.filter(({ isRated }) => isRated).map(({ id }) => id);
  const lines = [...papers.values()].map((paper) => {
    const { fit, strength, reason = '', strengthReason } = grades.get(paper.id) ?? {};
    const authors = paper.authors ?? [];
    const because = rated.filter((other) => other !== paper.id && reason.includes(other));
    return {
      id: paper.id,
      title: paper.title,
      authors:
        authors.length > MAX_AUTHORS ? [...authors.slice(0, MAX_AUTHORS), 'et al.'] : authors,
      categories: paper.categories ?? [],
      abstract: fit < SHORTLIST_MIN_FIT ? null : paper.abstract || null,
      verdict: null,
      grades: fit === undefined ? null : { scale: 'fit-strength', fit, strength },
      summary: '',
      reason,
      ...(strengthReason && { strengthReason }),
      read: notes.get(paper.id)?.read === 'full',
      shown: shown.has(paper.id),
      ...(because.length > 0 && { because }),
    };
  });
  const saved = [...notes].map(([paperId, { read, text }]) => [
    paperId,
    `# ${papers.get(paperId).title}\n\narXiv:${paperId}. Run ${id}, model ${models.reading}. ` +
      `Read: ${read}. The numbers used in the briefing were checked against these notes.\n\n${text}`,
  ]);
  const record = {
    run: id,
    key,
    form: 'app',
    screened: papers.size,
    // Stopping short of an incomplete list makes the next run ask for it again.
    coveredThrough: day.isComplete ? day.through : shiftIsoDate(day.from, -1),
    categories: day.categories,
    models,
    gaps: briefing.gaps,
    source: null,
    ...(day.addedLater && { addedLater: day.addedLater }),
  };
  return [record, { papers: lines, notes: new Map(saved), briefing }];
}

/**
 * A whole daily run.
 *
 * @param {Object} options  see `chooseToday` in run.js
 * @param {() => number} [options.spacing]  milliseconds between requests to arxiv.org
 * @returns {Promise<null | {page: string, run: string, key: string, spent: number, briefing: Object}>}
 *   null when there are no new papers. `page` is the file with the briefing.
 */
export const briefToday = (options) =>
  withRunLock(options, 'finished', async (signal) => {
    const run = await openRun(options, signal);
    const { runDir, memoryDir, config, remembered, log } = run;
    const runFile = path.join(runDir, 'run.json');
    const briefingFile = path.join(runDir, 'briefing.json');
    const finished = await readJson(runFile);
    if (finished?.page) {
      log(`${runDir} is finished already. For another run, name a new folder with --run.`);
      return { ...finished, briefing: await readJson(briefingFile) };
    }
    const chosen = await choose(run, options);
    if (!chosen) return null;
    const { day, choice, grades } = chosen;
    const get = openArxivPages({ spacing: options.spacing, signal, log });
    const draftFile = path.join(runDir, 'draft.json');
    const draft = await readJson(draftFile);
    const input = await gather(run, chosen, draft, get);
    const { read, related, material, gaps } = input;
    const save = (step) =>
      writeJson(draftFile, {
        read: read.map(({ id }) => id),
        related: [...related],
        earlier: [...material.earlier],
        readingGaps: gaps,
        ...step,
      });
    const written = await writeBriefing(run, input, draft, save);
    const suggestion =
      draft?.suggestion ??
      (await suggestChange({ memoryDir, day: day.through, remembered, models: run.models, log }));
    await save({ step: 'corrected', ...written, suggestion });
    const briefing = {
      ...written.briefing,
      ...suggestion,
      gaps: [...choice.gaps, ...gaps, ...written.gaps],
    };
    await writeJson(briefingFile, briefing);

    const { names, spent } = await run.models();
    const key = finished?.key ?? randomBytes(4).toString('hex');
    const id = await freeRunId(memoryDir, day.through, key);
    await writeJson(runFile, { run: id, key });
    const html = await buildPage(briefing, {
      run: id,
      day,
      grades,
      material,
      profile: run.profile,
      template: config.pageTemplate && path.resolve(memoryDir, config.pageTemplate),
      get,
      log,
    });
    const page = path.join(runDir, `aparture-${id}.html`);
    await atomicWriteFile(page, html);
    const models = { ...names, ...choice.models };
    await saveRun(
      memoryDir,
      ...runRecord({ id, key, day, grades, material, briefing, models, remembered })
    );
    const result = { run: id, key, page, spent: spent() };
    await writeJson(runFile, result);
    return { ...result, briefing };
  });
