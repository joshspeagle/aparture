// Reads the chosen papers in full: saves their text, and has a model write notes
// on each. The files are those of the skill's run folder.

import fs from 'node:fs/promises';
import path from 'node:path';
import { isAbortError } from '../abort.js';
import { AnalysisWorkerPool } from '../analyzer/rateLimit.js';
import { MIN_PDF_TEXT_CHARS, pdfText } from '../arxiv/pdfText.js';
import { ensureDomParser } from '../headless/runtime.js';
import { wrapPaper } from '../llm/paperBatch.js';
import { fileStem, readText } from '../memory/folder.js';
import { atomicWriteFile } from '../persistence/coldStore.js';
import { isAboutRequest, isOptional, unusableReply } from './askModel.js';
import { MARK } from './briefing.js';
import { readJson, writeJson } from './files.js';
import { readPaperHtml } from './paperText.js';
import { fillPrompt, skillRules } from './skillRules.js';
import {
  MIN_QUOTE_CHARS,
  quoteFinder,
  quoteLength,
  quotesIn,
  withoutQuotes,
} from './sourceChecks.js';

const CONCURRENCY = 3;
export const MIN_READS = 10;
// Notes of 700 words, and what a model reasons before them.
const NOTES_TOKENS = 5_000;
// After this many papers in a row, arXiv is out of reach or has refused the program.
const MAX_UNREACHED = 2;
// About 75,000 tokens. The main text of most papers is under half of that.
const MAX_TEXT_CHARS = 300_000;
const SHORT_TEXT_WORDS = 1000;
const WORDS_PER_MINUTE = 200;

const wordCount = (text) => text.split(/\s+/).filter(Boolean).length;

/** The web version, or the PDF's text when there is none or it holds too little, or null. */
async function download(get, id) {
  const page = await get(`html/${id}`);
  const web = page && readPaperHtml(page.toString('utf8'));
  if (web && wordCount(web.text) >= SHORT_TEXT_WORDS) return { ...web, html: true };
  const pdf = await get(`pdf/${id}`);
  const isPdf = pdf?.subarray(0, 5).toString() === '%PDF-';
  // A damaged or locked PDF has no text for anyone, however often it is asked for.
  const text = isPdf ? await pdfText(pdf).catch(() => '') : '';
  if (text.length >= MIN_PDF_TEXT_CHARS && text.length > (web?.text.length ?? 0)) {
    return { text, figures: [], html: Boolean(web) };
  }
  return web?.text.length >= MIN_PDF_TEXT_CHARS ? { ...web, html: true } : null;
}

/**
 * Saves the texts that the folder lacks, one request at a time.
 *
 * @param {object[]} papers
 * @param {string} folder
 * @param {{get: Function, log: (line: string) => void}} options  see arxivPages.js for `get`
 * @returns {Promise<{texts: Map<string, {text: string, figures: object[], html: boolean,
 *   mainWords?: number}>, unreached: string[]}>}  the texts by paper id, without the papers
 *   that have none, and the papers whose text arXiv may still have
 */
export async function savePaperTexts(papers, folder, { get, log }) {
  await ensureDomParser();
  await fs.mkdir(folder, { recursive: true });
  const texts = new Map();
  const unreached = [];
  let inARow = 0;
  for (const { id } of papers) {
    const file = path.join(folder, `${fileStem(id)}.txt`);
    const about = path.join(folder, `${fileStem(id)}.json`);
    let text = await readText(file);
    let facts = text && (await readJson(about));
    if (!facts) {
      if (inARow === MAX_UNREACHED) {
        unreached.push(id);
        continue;
      }
      let found;
      try {
        found = await download(get, id);
        inARow = 0;
      } catch (error) {
        if (isAbortError(error)) throw error;
        log(`${id}: no text. ${error.message}`);
        unreached.push(id);
        inARow++;
        continue;
      }
      if (!found) {
        log(`${id}: arXiv has no readable text of it.`);
        continue;
      }
      ({ text, ...facts } = found);
      await atomicWriteFile(file, text);
      await writeJson(about, facts);
      log(`${id}: ${wordCount(text)} words, ${facts.figures.length} figures.`);
    }
    texts.set(id, { ...facts, text });
  }
  return { texts, unreached };
}

/**
 * How many of the open reads to pay for, when `paid` of them fit into the limit
 * beside the briefing. A briefing from fewer than ten papers, for want of money
 * alone, is not worth its price.
 */
export function readsWithin(paid, open, done) {
  const total = done + open;
  if (done + paid >= Math.min(MIN_READS, total)) return paid;
  throw new Error(
    `The limit pays for ${done + paid} of ${total} full reads beside the briefing, so the run ` +
      'stops here. To go on, run it again with a higher limit (--limit).'
  );
}

/** What is wrong with the quotes of some notes, and the quotes that are right. */
function checkQuotes(notes, isInPaper) {
  const quotes = quotesIn(notes);
  const wrong = quotes.filter((q) => quoteLength(q) < MIN_QUOTE_CHARS || !isInPaper(q));
  return { wrong, right: quotes.length - wrong.length };
}

function parseNotes(file) {
  const [, header, text] = file.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  if (!text?.trim()) return null;
  const facts = Object.fromEntries(
    [...header.matchAll(/^(\w+): *(.+)$/gm)].map(([, name, value]) => [name, value])
  );
  return { read: facts.read, minutes: Number(facts.minutes ?? 0), text: text.trim() };
}

const cleanReply = (reply) =>
  reply
    .trim()
    .replace(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/, '$1')
    // Two brackets place a figure on the page, and the notes have none.
    .replace(MARK, (all, math) => math ?? '')
    // The memory folder and the page put a title of their own above the notes.
    .replace(/^#{1,2} /gm, '### ')
    .replace(/^---+$/gm, '')
    .trim();

/** The call for one paper's notes. `again` is the text for a second try. */
async function notesRequest(paper, source, { model, reader, rules }, again = '') {
  const figures = source.figures.map(({ id, caption }) => `- ${id}: ${caption}`);
  const body = [
    paper.title,
    (paper.authors ?? []).slice(0, 10).join(', '),
    `Abstract: ${paper.abstract}`,
    ...(figures.length > 0 ? ['Figures:', ...figures] : []),
    'Text:',
    source.text.slice(0, MAX_TEXT_CHARS),
    ...(source.text.length > MAX_TEXT_CHARS ? ['[The rest was cut.]'] : []),
  ].join('\n\n');
  const prompt = await fillPrompt('daily-notes.md', {
    reader,
    rules,
    paper: wrapPaper(`id="${paper.id}"`, body),
    again,
  });
  return { model, prompt, replyTokens: NOTES_TOKENS };
}

const secondTry = (notes, wrong) =>
  [
    'You wrote these notes on the paper before:',
    notes,
    wrong.length > 0
      ? `Code did not find these quotes in the paper, or they have fewer than ${MIN_QUOTE_CHARS} characters:\n\n${wrong.map((quote) => `- ${quote}`).join('\n')}`
      : 'They hold no quote from the paper.',
    'Return the whole notes again, with at least one quote that is copied exactly.',
  ].join('\n\n');

/**
 * Has a model write notes on every paper that has none in the folder yet.
 *
 * @param {object[]} papers
 * @param {Map<string, object>} texts  from `savePaperTexts`
 * @param {Object} options
 * @param {string} options.folder  where the notes are saved
 * @param {(request: Object) => Promise<string>} options.ask  see askModel.js
 * @param {(requests: Object[]) => number} options.callsLeft  how many of the calls the
 *   run can pay for beside the briefing. The papers after them are left out
 * @param {string} options.model
 * @param {string} options.reader  the profile with the learned rules
 * @param {(line: string) => void} options.log
 * @returns {Promise<{notes: Map<string, {read: 'full'|'part', minutes: number, text: string,
 *   isQuoted: boolean}>, failed: string[], unpaid: string[]}>}
 */
export async function readPapers(papers, texts, options) {
  const { folder, ask, callsLeft, log } = options;
  const shared = { ...options, rules: await skillRules('reading.md', ['Reading', 'Notes']) };
  await fs.mkdir(folder, { recursive: true });
  const notes = new Map();
  const failed = [];
  const open = [];
  const retries = []; // The notes without a right quote.

  for (const paper of papers) {
    const saved = parseNotes((await readText(noteFile(folder, paper.id))) ?? '');
    if (saved) {
      const { right } = checkQuotes(saved.text, quoteFinder(texts.get(paper.id).text));
      notes.set(paper.id, { ...saved, isQuoted: right > 0 });
    } else open.push({ paper, request: await notesRequest(paper, texts.get(paper.id), shared) });
  }
  const paid = callsLeft(open.map(({ request }) => request));
  const unpaid = open
    .splice(readsWithin(paid, open.length, notes.size))
    .map(({ paper }) => paper.id);

  async function save({ id }, reply, quotes) {
    const source = texts.get(id);
    const isCut = source.text.length > MAX_TEXT_CHARS;
    // An invented quote never stays.
    let text = withoutQuotes(reply, quotes.wrong);
    if (isCut) text += '\n\nThe text of this paper was cut, so its last part was not read.';
    const read = isCut ? 'part' : 'full';
    const minutes = Math.round((source.mainWords ?? 0) / WORDS_PER_MINUTE);
    const header = ['---', `read: ${read}`, 'source: script', `minutes: ${minutes}`, '---'];
    await atomicWriteFile(noteFile(folder, id), `${header.join('\n')}\n\n${text}\n`);
    notes.set(id, { read, minutes, text, isQuoted: quotes.right > 0 });
  }

  async function write({ paper, request }) {
    // Longer replies than planned can have used the money that the briefing needs.
    if (notes.size >= MIN_READS && callsLeft([request]) === 0) {
      unpaid.push(paper.id);
      return;
    }
    const source = texts.get(paper.id);
    const isInPaper = quoteFinder(source.text);
    const text = cleanReply(await ask(request));
    const quotes = checkQuotes(text, isInPaper);
    if (!withoutQuotes(text, quotes.wrong)) throw unusableReply('The model returned no notes.');
    await save(paper, text, quotes);
    log(`${notes.size} of ${papers.length} papers read.`);
    if (quotes.right > 0) return;
    const again = await notesRequest(paper, source, shared, secondTry(text, quotes.wrong));
    retries.push({ paper, request: again, isInPaper });
  }

  async function writeAgain({ paper, request, isInPaper }) {
    if (callsLeft([request]) === 0) return;
    try {
      const text = cleanReply(await ask(request));
      const quotes = checkQuotes(text, isInPaper);
      if (quotes.right > 0) await save(paper, text, quotes);
    } catch (error) {
      if (!isOptional(error)) throw Object.assign(error, { fatal: true });
    }
  }

  const pool = new AnalysisWorkerPool({ concurrency: CONCURRENCY });
  await pool.run(open, async (task) => {
    try {
      await write(task);
    } catch (error) {
      if (!isAboutRequest(error)) {
        error.fatal = true; // The other papers would fail in the same way.
        throw error;
      }
      failed.push(task.paper.id);
      log(`${task.paper.id}: no notes. ${error.message}`);
    }
  });
  // After the first notes on every paper, so that they do not take the money for those.
  await new AnalysisWorkerPool({ concurrency: CONCURRENCY }).run(retries, writeAgain);
  return { notes, failed, unpaid };
}

const noteFile = (folder, id) => path.join(folder, `${fileStem(id)}.md`);
