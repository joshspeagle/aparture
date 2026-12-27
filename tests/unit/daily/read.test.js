// Getting the texts of papers and having notes written on them.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openArxivPages } from '../../../lib/daily/arxivPages.js';
import { readPapers, readsWithin, savePaperTexts } from '../../../lib/daily/read.js';
import { ensureDomParser } from '../../../lib/headless/runtime.js';

vi.mock('../../../lib/arxiv/pdfText.js', () => ({
  MIN_PDF_TEXT_CHARS: 1000,
  pdfText: async (pdf) => {
    if (pdf.includes('damaged')) throw new Error('Invalid PDF structure');
    return pdf.toString().replace('%PDF-', '');
  },
}));

const SENTENCE = 'We measure the width of streams in 78 separate fields of the survey.';
const log = () => {};
const papers = [1, 2, 3].map((n) => ({
  id: `2612.0000${n}`,
  title: `Title ${n}`,
  authors: ['A. Author'],
  abstract: 'Abstract.',
}));

let folder;
beforeAll(() => ensureDomParser(), 20_000);
beforeEach(() => (folder = fs.mkdtempSync(path.join(os.tmpdir(), 'read-'))));
afterEach(() => {
  fs.rmSync(folder, { recursive: true, force: true });
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('savePaperTexts', () => {
  const page = (words, more = '') =>
    Buffer.from(`<html><body><p>${'word '.repeat(words)}</p>${more}</body></html>`);

  it('takes the web version, and the PDF when there is none or it is only a stub', async () => {
    const answers = {
      'html/2612.00001': page(1200, '<section class="ltx_appendix"><p>More words</p></section>'),
      'html/2612.00002': page(3),
      'pdf/2612.00002': Buffer.from(`%PDF-${'text '.repeat(900)}`),
      'pdf/2612.00003': Buffer.from('<html>Not a PDF</html>'),
    };
    const get = vi.fn(async (address) => answers[address] ?? null);
    const { texts, unreached } = await savePaperTexts(papers, folder, { get, log });
    expect([...texts.keys()]).toEqual(['2612.00001', '2612.00002']);
    expect(unreached).toEqual([]);
    expect(texts.get('2612.00001')).toMatchObject({ html: true, mainWords: 1200 });
    expect(texts.get('2612.00002')).toMatchObject({ html: true, figures: [] });
    expect(texts.get('2612.00002').text).toHaveLength(4500);

    // Saved texts are not asked for again.
    get.mockClear();
    const again = await savePaperTexts(papers.slice(0, 2), folder, { get, log });
    expect(get).not.toHaveBeenCalled();
    expect(again.texts.get('2612.00001')).toEqual(texts.get('2612.00001'));
  });

  it('goes on with the other papers when one cannot be reached', async () => {
    const get = async (address) => {
      if (address.endsWith('1')) throw new Error('arXiv answered 403');
      return page(1200);
    };
    const { texts, unreached } = await savePaperTexts(papers, folder, { get, log });
    expect([...texts.keys()]).toEqual(['2612.00002', '2612.00003']);
    expect(unreached).toEqual(['2612.00001']);
  });

  it('counts a PDF that cannot be opened as a paper without a text', async () => {
    const get = async (address) => (address.startsWith('pdf') ? Buffer.from('%PDF-damaged') : null);
    const { texts, unreached } = await savePaperTexts(papers, folder, { get, log });
    expect([texts.size, unreached]).toEqual([0, []]);
  });

  it('asks for no more papers after two in a row that cannot be reached', async () => {
    const get = vi.fn(async () => {
      throw new Error('arXiv answered 403');
    });
    const { unreached } = await savePaperTexts(papers, folder, { get, log });
    expect(unreached).toEqual(papers.map(({ id }) => id));
    expect(get).toHaveBeenCalledTimes(2);
  });
});

describe('readPapers', () => {
  const notes = `### Results\n\nIt has 78 fields.\n\n> ${SENTENCE}`;
  const all = papers;
  const read = (
    ask,
    { papers = all, text = `Intro. ${SENTENCE}`, callsLeft = (list) => list.length } = {}
  ) =>
    readPapers(papers, new Map(papers.map(({ id }) => [id, { text, figures: [], html: true }])), {
      folder,
      ask,
      callsLeft,
      model: 'm',
      reader: 'My profile',
      log,
    });

  it('saves the notes, without a code fence and without figure marks', async () => {
    const ask = vi.fn(async () => `\`\`\`markdown\n${notes}\n\n[[S1.F1]]\n\`\`\``);
    const found = await read(ask);
    expect(found.notes.get('2612.00001')).toEqual({
      read: 'full',
      minutes: 0,
      text: notes,
      isQuoted: true,
    });
    expect(ask.mock.calls[0][0].prompt).toContain('## Reading');
    ask.mockClear();
    expect((await read(ask)).notes).toEqual(found.notes);
    expect(ask).not.toHaveBeenCalled();
  });

  it('says that a paper was read in part when its text was cut', async () => {
    const ask = vi.fn(async () => notes);
    const found = await read(ask, { text: `${SENTENCE} ${'word '.repeat(70_000)}` });
    expect(ask.mock.calls[0][0].prompt).toContain('[The rest was cut.]');
    expect(found.notes.get('2612.00001')).toMatchObject({ read: 'part' });
    expect(found.notes.get('2612.00001').text).toContain('its last part was not read');
  });

  it('leaves out the papers that the limit does not pay for', async () => {
    // Papers that were read before count toward the ten that a briefing needs.
    const more = Array.from({ length: 11 }, (_, n) => ({ ...papers[0], id: `2612.001${10 + n}` }));
    const all = [...papers, ...more];
    const found = await read(async () => notes, { callsLeft: () => 12, papers: all });
    expect(found.notes.size).toBe(12);
    expect(found.unpaid).toEqual(all.slice(12).map(({ id }) => id));
    await expect(
      read(async () => notes, { callsLeft: () => 1, papers: all })
    ).resolves.toMatchObject({ unpaid: [all[13].id] });
    fs.rmSync(folder, { recursive: true });
    const poor = read(async () => notes, { callsLeft: () => 9, papers: all });
    await expect(poor).rejects.toThrow('pays for 9 of 14 full reads');
  });

  it('leaves out the last papers when the first ones cost more than planned', async () => {
    const all = Array.from({ length: 14 }, (_, n) => ({ ...papers[0], id: `2612.001${10 + n}` }));
    const ask = vi.fn(async () => notes);
    const found = await read(ask, {
      papers: all,
      callsLeft: (list) => (list.length > 1 ? list.length : 0),
    });
    expect(found.notes.size).toBeGreaterThanOrEqual(10);
    expect(found.unpaid.length).toBeGreaterThan(0);
    expect(found.notes.size + found.unpaid.length).toBe(14);
  });

  it('lowers headings that would look like a new reading, and drops rules', async () => {
    const found = await read(async () => `# Title\n\n## Results\n\n---\n\n> ${SENTENCE}`);
    expect(found.notes.get('2612.00001').text).toMatch(/^### Title\n\n### Results\n+> We/);
  });

  it('counts notes that are empty, or only an invented quote, as failed', async () => {
    const replies = [
      '',
      '```markdown\n\n```',
      '> Nobody wrote this sentence anywhere in the paper.',
    ];
    const found = await read(async () => replies.pop());
    expect(found.failed.toSorted()).toEqual(papers.map(({ id }) => id));
  });

  it('keeps the first notes when the second try for a quote fails', async () => {
    const noMoney = Object.assign(new Error('limit'), { code: 'OVER_LIMIT' });
    const ask = async ({ prompt }) => {
      if (prompt.includes('You wrote these notes')) throw noMoney;
      return 'It has 78 fields.';
    };
    const found = await read(ask);
    expect(found.notes.get('2612.00001')).toMatchObject({
      text: 'It has 78 fields.',
      isQuoted: false,
    });
    // The money for the briefing pays for no second try.
    fs.rmSync(folder, { recursive: true });
    const once = vi.fn(async () => 'It has 78 fields.');
    await read(once, { callsLeft: (list) => (list.length === 3 ? 3 : 0) });
    expect(once).toHaveBeenCalledTimes(3);
  });

  it('goes on after a paper that the model declines, and stops at any other failure', async () => {
    const declined = Object.assign(new Error('cut'), { code: 'OUTPUT_TRUNCATED' });
    const ask = async ({ prompt }) => {
      if (prompt.includes('Title 2')) throw declined;
      return notes;
    };
    expect((await read(ask)).failed).toEqual(['2612.00002']);
    const broken = async () => {
      throw new Error('no connection');
    };
    fs.rmSync(folder, { recursive: true });
    await expect(read(broken)).rejects.toThrow('no connection');
  });
});

describe('openArxivPages', () => {
  it('waits between requests, tries again after a passing failure, and stays on arXiv', async () => {
    vi.useFakeTimers();
    const times = [];
    const answers = [
      new Response('', { status: 503, headers: { 'retry-after': '30' } }),
      new Response('page'),
      new Response('', { status: 404 }),
    ];
    vi.stubGlobal('fetch', async (url) => {
      times.push([Date.now(), url]);
      return answers.shift();
    });
    const start = Date.now();
    const get = openArxivPages({ spacing: () => 15_000, log });
    const both = Promise.all([get('html/2612.00001').then(String)]).then(async ([first]) => [
      first,
      await get('html/2612.00002'),
    ]);
    await vi.runAllTimersAsync();
    expect(await both).toEqual(['page', null]);
    expect(times.map(([time]) => time - start)).toEqual([0, 30_000, 45_000]);
    expect(times[0][1]).toBe('https://arxiv.org/html/2612.00001');
  });

  it('gives up at once on a refusal', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 403 }));
    vi.stubGlobal('fetch', fetchImpl);
    await expect(openArxivPages({ spacing: () => 0, log })('html/1')).rejects.toThrow('403');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('readsWithin', () => {
  it('pays for ten papers or all of them, and stops the run at fewer', () => {
    expect(readsWithin(10, 12, 0)).toBe(10);
    expect(readsWithin(4, 6, 6)).toBe(4);
    expect(readsWithin(3, 3, 0)).toBe(3);
    expect(readsWithin(0, 0, 0)).toBe(0);
    expect(() => readsWithin(2, 3, 0)).toThrow('pays for 2 of 3 full reads');
    expect(() => readsWithin(3, 6, 6)).toThrow('run it again with a higher limit');
  });
});
