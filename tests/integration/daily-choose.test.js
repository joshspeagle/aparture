// `aparture choose` from start to end, with invented papers. arXiv is replaced
// by a preloaded fetch, and the model by a local server.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PROVIDERS } from '../../lib/llm/providers.js';
import { startProviderServer } from '../helpers/providerServer.js';

const ROOT = path.resolve(__dirname, '../..');
const PAPERS = 90;
const idOf = (i) => `2612.${String(i).padStart(5, '0')}`;

const FAKE_ARXIV = `
const papers = Array.from({ length: ${PAPERS} }, (_, i) => \`<record><header><datestamp>2026-12-22</datestamp></header>
  <metadata><arXivRaw><id>2612.\${String(i + 1).padStart(5, '0')}</id>
  <version version="v1"><date>Mon, 21 Dec 2026 12:00:00 GMT</date></version>
  <title>Paper \${i + 1} on stellar streams</title><authors>A. Author, B. Other, \${i === 89 ? 'Zoë Reader' : 'C. Third'}</authors>
  <categories>astro-ph.GA</categories><abstract>Abstract \${i + 1}.</abstract></arXivRaw></metadata></record>\`);
globalThis.fetch = async () =>
  new Response('<OAI-PMH><ListRecords>' + papers.join('') + '</ListRecords></OAI-PMH>');
`;

let dir;
let stop;
let prompts;
let answer;

// Paper n gets a Fit of n / 10, and the ranking turns the order of the grades around.
const papersIn = (prompt) =>
  [...prompt.matchAll(/<paper index="(\d+)">\nPaper (\d+) on/g)].map(([, index, n]) => ({
    index: Number(index),
    n: Number(n),
  }));
const gradeRows = (prompt) =>
  papersIn(prompt).map(({ index, n }) => ({
    paperIndex: index,
    reason: `Paper ${n}`,
    fit: n / 10,
    strength: 7,
  }));
const isGrading = (prompt) => prompt.includes('Papers to grade:');
function usualAnswer(prompt) {
  if (isGrading(prompt)) return { grades: gradeRows(prompt) };
  const order = papersIn(prompt)
    .sort((a, b) => a.n - b.n)
    .map(({ index }) => index);
  return { order, read: order };
}

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aparture-choose-'));
  prompts = [];
  answer = usualAnswer;
  stop = await startProviderServer((_req, res, body) => {
    const prompt = JSON.parse(body).messages[0].content;
    prompts.push(prompt);
    const reply = answer(prompt);
    const message = { content: JSON.stringify(reply) };
    res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        choices: [{ message, finish_reason: 'stop' }],
        usage: { prompt_tokens: 100_000, completion_tokens: 10 },
      })
    );
  });

  fs.writeFileSync(path.join(dir, 'arxiv.mjs'), FAKE_ARXIV);
  const memory = path.join(dir, 'memory');
  fs.mkdirSync(memory);
  const model = 'own-server/test';
  writeJson('memory/config.json', {
    format: 1,
    categories: ['astro-ph.GA'],
    fullReads: 4,
    models: { grading: model, ranking: model },
  });
  fs.writeFileSync(path.join(memory, 'profile.md'), 'I study stellar streams.\n');
  fs.writeFileSync(path.join(memory, 'learned.md'), '## Selection\n\n- No catalogues\n');
});

afterEach(async () => {
  await stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

function writeJson(name, value) {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
}
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));

/** A finished run of the memory folder that showed one paper. */
function earlierRun(paper) {
  writeJson('memory/runs/2026-12-18/run.json', { run: '2026-12-18', coveredThrough: '2026-12-18' });
  fs.writeFileSync(
    path.join(dir, 'memory/runs/2026-12-18/papers.jsonl'),
    `${JSON.stringify({ title: 'Older streams', abstract: 'Streams.', shown: true, ...paper })}\n`
  );
}

function choose(...flags) {
  const args = ['--import', path.join(dir, 'arxiv.mjs'), 'bin/aparture.mjs', 'choose'];
  const env = {
    ...process.env,
    APARTURE_LLM_URL: PROVIDERS['own-server'].baseUrl,
    APARTURE_LLM_CONTEXT: '1000000',
    APARTURE_MEMORY_DIR: path.join(dir, 'memory'),
  };
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [...args, '--run', path.join(dir, 'run'), '--now', '2026-12-22T12:00:00Z', ...flags],
      { cwd: ROOT, env },
      (error, _stdout, stderr) => resolve({ code: error?.code ?? 0, stderr })
    );
  });
}

describe('aparture choose', () => {
  it('grades every paper once, ranks the best together, and chooses the ones to read', async () => {
    earlierRun({ id: '2611.00001' });
    fs.writeFileSync(
      path.join(dir, 'memory/feedback.jsonl'),
      `${JSON.stringify({ at: '2026-12-18T09:00:00Z', run: '2026-12-18', source: 'page', type: 'star', id: '2611.00001' })}\n`
    );
    const { code, stderr } = await choose();
    expect(code, stderr).toBe(0);

    const grading = prompts.filter(isGrading);
    expect(grading).toHaveLength(2);
    expect(grading.flatMap(papersIn)).toHaveLength(PAPERS);
    expect(grading[0]).toContain('I study stellar streams.');
    expect(grading[0]).toContain('- No catalogues');
    expect(grading[0]).toContain(
      'Earlier: 2611.00001 (2026-12-18, in a briefing; star on 2026-12-18) Older streams'
    );

    const [ranking] = prompts.filter((prompt) => !isGrading(prompt));
    expect(papersIn(ranking)).toHaveLength(60);
    expect(ranking).toContain('At most 4 papers');
    // The 60 best are papers 31 to 90, and the model likes the lowest number best.
    // Papers under a Fit of 6 are never read in full.
    const choice = readJson('run/choice.json');
    expect(choice.order).toHaveLength(60);
    expect(choice.order[0]).toBe(idOf(31));
    expect(choice.read).toEqual([60, 61, 62, 63].map(idOf));
    expect(choice.gaps).toEqual([]);
    expect(stderr).toContain('Paper 31 on stellar streams');
    expect(readJson('run/papers/01.json')).toMatchObject({
      from: '2026-12-22',
      through: '2026-12-22',
      categories: ['astro-ph.GA'],
    });
  }, 30_000);

  it('goes on after a stop without asking for the saved grades again', async () => {
    let calls = 0;
    answer = (prompt) => (++calls === 2 ? { status: 401 } : usualAnswer(prompt));
    const stopped = await choose();
    expect(stopped.code).toBe(1);
    expect(stopped.stderr).toContain(`add --run ${path.join(dir, 'run')}`);
    expect(fs.existsSync(path.join(dir, 'run/choice.json'))).toBe(false);
    const saved = readJson('run/grades/01.json').length;
    expect(saved).toBe(45);

    prompts = [];
    answer = usualAnswer;
    expect((await choose()).code).toBe(0);
    expect(prompts.filter(isGrading).flatMap(papersIn)).toHaveLength(PAPERS - saved);

    // A finished run calls no model.
    prompts = [];
    expect((await choose()).stderr).toContain('Paper 31 on stellar streams');
    expect(prompts).toEqual([]);
  }, 30_000);

  it("grades the reader's own paper, and does not rank it", async () => {
    const config = readJson('memory/config.json');
    writeJson('memory/config.json', { ...config, authorNames: ['Zoe Reader'] });
    const { code, stderr } = await choose();
    expect(code, stderr).toBe(0);
    const { papers } = readJson('run/papers/01.json');
    expect(papers.filter(({ own }) => own).map(({ id }) => id)).toEqual([idOf(90)]);
    expect(prompts.filter(isGrading).join('').split('| by the reader')).toHaveLength(2);
    expect(readJson('run/choice.json').order).not.toContain(idOf(90));
  }, 30_000);

  it('stops before the harvest when the names of the reader are not a list', async () => {
    const config = readJson('memory/config.json');
    writeJson('memory/config.json', { ...config, authorNames: 'Zoe Reader' });
    const { code, stderr } = await choose();
    expect(code).toBe(1);
    expect(stderr).toContain('has to be a list of names');
    expect(stderr).not.toContain('newest announcement');
  }, 30_000);

  it('leaves out the papers that an earlier run screened', async () => {
    earlierRun({ id: idOf(90) });
    await choose();
    expect(prompts.filter(isGrading).flatMap(papersIn)).toHaveLength(PAPERS - 1);
  }, 30_000);

  it('says which announcements it leaves out', async () => {
    earlierRun({ id: '2609.00001' });
    writeJson('memory/runs/2026-12-18/run.json', { coveredThrough: '2026-10-01' });
    await choose();
    expect(readJson('run/choice.json').gaps).toEqual([
      'Announcements after 2026-10-01 and before 2026-11-22 are left out.',
    ]);
  }, 30_000);

  it('goes no further in a folder that the skill made', async () => {
    writeJson('run/papers/01.json', { source: 'script', papers: [] });
    const { code, stderr } = await choose();
    expect(code).toBe(1);
    expect(stderr).toContain('The agent skill made');
    expect(prompts).toEqual([]);
  }, 30_000);

  it('says what is missing before it fetches anything', async () => {
    fs.writeFileSync(path.join(dir, 'memory/profile.md'), '');
    expect((await choose()).stderr).toContain('holds no profile');
    const { code, stderr } = await choose('--limit', 'none');
    expect(code).toBe(1);
    expect(stderr).toContain('--limit is an amount');
  }, 30_000);

  it.each([
    ['a mistyped flag', ['--limt', '2'], "Unknown option '--limt'"],
    ['a flag of the other command', ['--spacing-ms', '5'], "Unknown option '--spacing-ms'"],
    ['a flag without its value', ['--limit'], "'--limit <value>' argument missing"],
    ['a stray word', ['2'], "Unexpected argument '2'"],
  ])('does not start with %s', async (_, flags, message) => {
    const { code, stderr } = await choose(...flags);
    expect(code).toBe(2);
    expect(stderr).toContain(message);
    expect(fs.existsSync(path.join(dir, 'run'))).toBe(false);
  });
});
