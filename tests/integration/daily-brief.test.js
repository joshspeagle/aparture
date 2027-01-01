// `aparture brief` after a finished `choose`, with invented papers. arXiv's pages
// come from a preloaded fetch, and the model is a local server.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { PROVIDERS } from '../../lib/llm/providers.js';
import { saveFromPage } from '../../lib/memory/pageReactions.js';
import { startProviderServer } from '../helpers/providerServer.js';

const ROOT = path.resolve(__dirname, '../..');
const MODEL = 'own-server/test';
const idOf = (n) => `2612.0000${n}`;
const sentence = (n) => `Paper number ${n} measures the width of streams in 78 separate fields.`;

// Paper 3 has neither a web version nor a PDF.
const FAKE_ARXIV = `
const filler = 'word '.repeat(1200);
globalThis.fetch = async (url) => {
  const n = String(url).match(/html\\/2612\\.0000([124])$/)?.[1];
  if (!n) return new Response('', { status: 404 });
  return new Response(
    '<html><body><article><p>Paper number ' + n +
    ' measures the width of streams in 78 separate fields.</p><p>' + filler + '</p></article></body></html>'
  );
};
`;

let dir;
let stop;
let calls;
let answer;

const idsIn = (text) => [...text.matchAll(/<paper id="([^"]+)">/g)].map((match) => match[1]);
const kindOf = (prompt) =>
  ({
    'You read one': 'notes',
    'You write a ': 'briefing',
    'You correct ': 'fix',
    'You read a b': 'cold read',
    'You compare ': 'fact check',
    'You look aft': 'suggestion',
  })[prompt.slice(0, 12)];

function usualAnswer(prompt) {
  switch (kindOf(prompt)) {
    case 'notes':
      return `### Results\n\nIt has 78 fields.\n\n> ${sentence(prompt.match(/Paper number (\d)/)[1])}`;
    case 'briefing': {
      const [read, others] = prompt.split('The next papers in the ranking:');
      return {
        headline: 'Streams are wider',
        lede: `Read [the first](${idOf(1)}).`,
        themes: [
          {
            title: 'Streams',
            intro: 'They share a problem.',
            papers: idsIn(read).map((id) => ({
              id,
              short: `About ${id}`,
              pitch: 'It measures widths.',
              text: 'It covers 78 fields.',
              more: 'By counting.',
              for_reader: '',
              because: '',
              figure: { id: '', caption: '' },
            })),
          },
        ],
        also: idsIn(others).map((id) => ({ id, line: 'Another result.' })),
        missed: [],
      };
    }
    case 'cold read':
      return {
        papers: [...prompt.matchAll(/^### .*\((.+)\)$/gm)].map(([, id]) => ({
          id,
          problem: 'p',
          idea: 'i',
          result: 'r',
          limit: 'l',
          lost: [],
        })),
      };
    case 'fact check':
      return { problems: [] };
    default:
      return { changes: [] };
  }
}

function writeJson(name, value) {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
}
const readText = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
const readJson = (name) => JSON.parse(readText(name));

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aparture-brief-'));
  calls = [];
  answer = usualAnswer;
  stop = await startProviderServer((_req, res, body) => {
    const prompt = JSON.parse(body).messages[0].content;
    calls.push(kindOf(prompt));
    const reply = answer(prompt);
    const content = typeof reply === 'string' ? reply : JSON.stringify(reply);
    res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        choices: [{ message: { content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: Math.ceil(prompt.length / 4), completion_tokens: 10 },
      })
    );
  });
  fs.writeFileSync(path.join(dir, 'arxiv.mjs'), FAKE_ARXIV);
  const steps = ['grading', 'ranking', 'reading', 'writing', 'checking'];
  writeJson('memory/config.json', {
    format: 1,
    categories: ['astro-ph.GA'],
    models: Object.fromEntries(steps.map((step) => [step, MODEL])),
  });
  fs.writeFileSync(path.join(dir, 'memory/profile.md'), 'I study stellar streams.\n');
  fs.writeFileSync(path.join(dir, 'memory/learned.md'), '## Writing\n\n- Start with the limit\n');

  // What `choose` leaves behind: five papers, of which the first three are to be read.
  const ids = [1, 2, 3, 4, 5].map(idOf);
  writeJson('run/papers/01.json', {
    source: 'app',
    from: '2026-12-22',
    through: '2026-12-22',
    isComplete: true,
    gaps: [],
    categories: ['astro-ph.GA'],
    papers: ids.map((id) => ({
      id,
      title: `Title of ${id}`,
      authors: ['A. Author'],
      abstract: 'An abstract.',
      categories: ['astro-ph.GA'],
      license: null,
    })),
  });
  writeJson(
    'run/grades/01.json',
    ids.map((id, i) => [id, i === 4 ? 1 : 8, 5, `Reason ${i + 1}`])
  );
  writeJson('run/choice.json', {
    order: ids.slice(0, 4),
    read: ids.slice(0, 3),
    ungraded: [],
    gaps: ['A gap of the first half.'],
  });
});

afterEach(async () => {
  await stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

function brief(...flags) {
  const args = ['--import', path.join(dir, 'arxiv.mjs'), 'bin/aparture.mjs', 'brief'];
  const env = {
    ...process.env,
    APARTURE_LLM_URL: PROVIDERS['own-server'].baseUrl,
    APARTURE_LLM_CONTEXT: '1000000',
    APARTURE_MEMORY_DIR: path.join(dir, 'memory'),
  };
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [...args, '--run', path.join(dir, 'run'), '--spacing-ms', '0', ...flags],
      { cwd: ROOT, env },
      (error, _stdout, stderr) => resolve({ code: error?.code ?? 0, stderr })
    );
  });
}

describe('aparture brief', () => {
  it('calls no model on a day whose only match is by the reader', async () => {
    const day = readJson('run/papers/01.json');
    day.papers[0].own = true;
    writeJson('run/papers/01.json', day);
    writeJson('run/choice.json', { order: [], read: [], ungraded: [], gaps: [] });
    const { code, stderr } = await brief();
    expect(code, stderr).toBe(0);
    expect(calls).toEqual([]);
    const { lede, also } = readJson('run/briefing.json');
    expect(lede).toContain('none by others had a Fit of 3');
    expect(also).toEqual([{ id: idOf(1), line: 'You wrote this paper.' }]);
  });

  it("gives the reader's own paper one line, also when the model forgets it", async () => {
    const day = readJson('run/papers/01.json');
    day.papers[4].own = true;
    writeJson('run/papers/01.json', day);
    const own = idOf(5);
    let writing;
    answer = (prompt) => {
      const reply = usualAnswer(prompt);
      if (kindOf(prompt) !== 'briefing') return reply;
      writing = prompt;
      reply.also = reply.also.filter(({ id }) => id !== own);
      reply.missed = [{ id: own, reason: 'Low Fit.' }];
      return reply;
    };
    const { code, stderr } = await brief();
    expect(code, stderr).toBe(0);
    expect(writing.split(`<paper id="${own}">`)[1].split('</paper>')[0]).toContain(
      'By the reader.'
    );
    const { also, missed } = readJson('run/briefing.json');
    expect(also[0]).toEqual({ id: own, line: 'You wrote this paper.' });
    expect(missed.map(({ id }) => id)).not.toContain(own);
  });

  it('reads the chosen papers, builds the page, and saves the run', async () => {
    const prompts = [];
    answer = (prompt) => {
      prompts.push(prompt);
      return usualAnswer(prompt);
    };
    const { code, stderr } = await brief();
    expect(code, stderr).toBe(0);
    expect(calls.toSorted()).toEqual(['briefing', 'cold read', 'fact check', 'notes', 'notes']);
    const writing = prompts.find((prompt) => kindOf(prompt) === 'briefing');
    expect(writing).toContain('- Start with the limit');

    const { page } = readJson('run/run.json');
    const { document } = new JSDOM(fs.readFileSync(page, 'utf8'), { runScripts: 'dangerously' })
      .window;
    expect(document.querySelector('h1').textContent).toBe('Streams are wider');
    expect(document.querySelectorAll('article')).toHaveLength(2);
    expect(document.querySelector('.facts').textContent).toContain('2 papers explained from 5');
    const about = document.querySelector('.gaps').textContent;
    expect(about).toContain('A gap of the first half.');
    expect(about).toContain(`arXiv has no readable text of ${idOf(3)}.`);

    const saved = 'memory/runs/2026-12-22';
    expect(readJson(`${saved}/run.json`)).toMatchObject({
      form: 'app',
      screened: 5,
      coveredThrough: '2026-12-22',
    });
    const papers = readText(`${saved}/papers.jsonl`).trim().split('\n').map(JSON.parse);
    expect(papers.map(({ read, shown }) => [read, shown])).toEqual([
      [true, true],
      [true, true],
      [false, false],
      [false, false],
      [false, false],
    ]);
    expect(papers[4].abstract).toBeNull();
    expect(readText(`memory/notes/${idOf(1)}.md`)).toContain(`> ${sentence(1)}`);
    expect(readJson(`${saved}/briefing.json`).also.map(({ id }) => id)).toEqual([3, 4].map(idOf));
  }, 30_000);

  it('proposes a rule after a comment, and the reader accepts it on the page', async () => {
    const comment = { at: '2026-12-21T10:00:00Z', run: null, source: 'page', type: 'comment' };
    const words = { ...comment, text: 'No simulations, please' };
    fs.writeFileSync(path.join(dir, 'memory/feedback.jsonl'), `${JSON.stringify(words)}\n`);
    fs.appendFileSync(path.join(dir, 'memory/learned.md'), '\n## Selection\n');
    const edit = {
      file: 'learned.md',
      section: 'Selection',
      find: '',
      replace: '- No simulations',
      why: 'You asked for no simulations.',
      papers: [],
    };
    answer = (prompt) =>
      kindOf(prompt) === 'suggestion'
        ? { edit, question: { text: '', options: [] } }
        : usualAnswer(prompt);
    const { code, stderr } = await brief();
    expect(code, stderr).toBe(0);
    expect(calls.filter((kind) => kind === 'suggestion')).toHaveLength(1);
    expect(readJson('memory/runs/2026-12-22/briefing.json')).toMatchObject({
      edit,
      question: null,
    });
    expect(readText('memory/learned.md')).not.toContain('No simulations');

    const html = fs.readFileSync(readJson('run/run.json').page, 'utf8');
    const { document } = new JSDOM(html, { runScripts: 'dangerously' }).window;
    expect(document.querySelector('.ask').textContent).toContain('You asked for no simulations.');
    document.querySelector('[data-say="accept"]').click();
    const said = await saveFromPage(
      path.join(dir, 'memory'),
      document.querySelector('#ap-text').value
    );
    expect(said).toMatchObject({ added: 1, unread: [], edit: 'Changed your rules.' });
    expect(readText('memory/learned.md')).toContain('## Selection\n- No simulations\n');
  }, 30_000);

  it('finishes when the suggestion cannot be read, and leaves it out', async () => {
    const comment = { at: '2026-12-21T10:00:00Z', type: 'comment', text: 'Shorter' };
    fs.writeFileSync(path.join(dir, 'memory/feedback.jsonl'), `${JSON.stringify(comment)}\n`);
    answer = (prompt) =>
      kindOf(prompt) === 'suggestion' ? 'I would change nothing.' : usualAnswer(prompt);
    const { code, stderr } = await brief();
    expect(code, stderr).toBe(0);
    expect(stderr).toContain('No change to the profile is proposed.');
    const saved = readJson('memory/runs/2026-12-22/briefing.json');
    expect(saved).toMatchObject({ headline: 'Streams are wider', edit: null, question: null });
  }, 30_000);

  it('goes on after a stop without paying for the same work again', async () => {
    answer = (prompt) => (kindOf(prompt) === 'briefing' ? { status: 401 } : usualAnswer(prompt));
    const stopped = await brief();
    expect(stopped.code).toBe(1);
    expect(stopped.stderr).toContain(`add --run ${path.join(dir, 'run')}`);
    expect(fs.existsSync(path.join(dir, 'memory/runs'))).toBe(false);

    calls = [];
    answer = usualAnswer;
    expect((await brief()).code).toBe(0);
    expect(calls).not.toContain('notes');

    // A finished run calls no model and is saved once.
    calls = [];
    const again = await brief();
    expect(again.stderr).toContain('is finished already');
    expect(calls).toEqual([]);
    expect(fs.readdirSync(path.join(dir, 'memory/runs'))).toEqual(['2026-12-22']);
  }, 30_000);

  it('writes from the same papers after a stop, and does not pay for a finished check again', async () => {
    const lost = { where: 'opening', field: 'lede', quote: 'Read', what: 'Wrong.' };
    answer = (prompt) => {
      if (kindOf(prompt) === 'fact check') return { problems: [lost] };
      return kindOf(prompt) === 'fix' ? { status: 401 } : usualAnswer(prompt);
    };
    expect((await brief()).code).toBe(1);
    const draft = readJson('run/draft.json');
    expect(draft).toMatchObject({ step: 'reviewed', read: [1, 2].map(idOf) });

    // arXiv has the text of paper 3 now, and it still has no place in this briefing.
    fs.writeFileSync(path.join(dir, 'arxiv.mjs'), FAKE_ARXIV.replace('[124]', '[1234]'));
    calls = [];
    answer = usualAnswer;
    expect((await brief()).code).toBe(0);
    expect(calls).toEqual(['fix', 'fix']);
    expect(readJson('run/briefing.json').gaps.join('\n')).toContain(
      'A check of the opening failed: "Read" differs from its source. Wrong.'
    );
  }, 30_000);

  it('stops when arXiv is out of reach, and goes on later', async () => {
    fs.writeFileSync(
      path.join(dir, 'arxiv.mjs'),
      "globalThis.fetch = async () => new Response('', { status: 403 });"
    );
    const { code, stderr } = await brief();
    expect(code).toBe(1);
    expect(stderr).toContain('gave the text of 0 of 3 papers');
    expect(calls).toEqual([]);
    fs.writeFileSync(path.join(dir, 'arxiv.mjs'), FAKE_ARXIV);
    expect((await brief()).code).toBe(0);
  }, 30_000);

  it('goes on without the only chosen paper when the model writes no notes on it', async () => {
    writeJson('run/choice.json', { ...readJson('run/choice.json'), read: [idOf(1)] });
    answer = (prompt) => (kindOf(prompt) === 'notes' ? '```\n\n```' : usualAnswer(prompt));
    const { code, stderr } = await brief();
    expect(code, stderr).toBe(0);
    expect(readJson('run/briefing.json').gaps.join('\n')).toContain('The model wrote no notes on');
  }, 30_000);

  it('stops when the model writes no notes on most papers', async () => {
    answer = (prompt) => (kindOf(prompt) === 'notes' ? '```\n\n```' : usualAnswer(prompt));
    const { code, stderr } = await brief();
    expect(code).toBe(1);
    expect(stderr).toContain('wrote no usable notes on 2 of 2 papers');
    expect(fs.existsSync(path.join(dir, 'memory/runs'))).toBe(false);
  }, 30_000);

  it('asks once more for a quote, and never keeps an invented one', async () => {
    const invented = 'The authors never wrote this sentence anywhere in the whole paper.';
    answer = (prompt) =>
      kindOf(prompt) === 'notes' ? `### Results\n\nWidths.\n\n> ${invented}` : usualAnswer(prompt);
    const { code, stderr } = await brief();
    expect(code, stderr).toBe(0);
    expect(calls.filter((kind) => kind === 'notes')).toHaveLength(4);
    expect(readText(`memory/notes/${idOf(1)}.md`)).not.toContain(invented);
    expect(stderr).toContain('No quote from the paper could be checked for');
  }, 30_000);

  it('saves a day without a match, so that its papers are not graded again', async () => {
    writeJson('run/choice.json', { order: [], read: [], ungraded: [], gaps: [] });
    const { code, stderr } = await brief();
    expect(code, stderr).toBe(0);
    expect(calls).toEqual([]);
    expect(stderr).toContain('No new paper matched your profile');
    expect(readJson('memory/runs/2026-12-22/run.json').screened).toBe(5);
  }, 30_000);
});
