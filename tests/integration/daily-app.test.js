// The app's daily runs: the route starts `aparture choose` and `brief` as processes
// of their own. arXiv's pages come from a preloaded fetch, the model is a local server,
// and the papers are already fetched and graded.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import handler from '../../pages/api/daily.js';
import { encodePasswordHeader } from '../../lib/auth/passwordHeader.js';
import { localDateStr } from '../../lib/dates.js';
import { PROVIDERS } from '../../lib/llm/providers.js';
import { startProviderServer } from '../helpers/providerServer.js';

const MODEL = 'own-server/test';
const IDS = [1, 2, 3].map((n) => `2612.0000${n}`);
const SENTENCE = 'We measure the width of streams in 78 separate fields of the survey.';
const PAGE = `<html><body><article><p>${SENTENCE}</p><p>${'word '.repeat(1200)}</p></article></body></html>`;
const DAY = '2026-12-22';
const STEPS = ['grading', 'ranking', 'reading', 'writing', 'checking'];
const CONFIG = {
  format: 1,
  categories: ['astro-ph.GA'],
  models: Object.fromEntries(STEPS.map((step) => [step, MODEL])),
};

let dir;
let stopServer;
let calls;
let delay;
let refusal;

function answer(prompt) {
  if (prompt.startsWith('You read one')) return `### Results\n\n78 fields.\n\n> ${SENTENCE}`;
  if (prompt.startsWith('You write a ')) {
    const read = prompt.split('The next papers in the ranking:')[0];
    return {
      headline: 'Streams are wider',
      lede: 'Read it.',
      themes: [
        {
          title: 'Streams',
          intro: 'They share a problem.',
          papers: [...read.matchAll(/<paper id="([^"]+)">/g)].map(([, id]) => ({
            id,
            short: `About ${id}`,
            pitch: 'It measures widths.',
            text: 'It covers 78 fields.',
          })),
        },
      ],
    };
  }
  return prompt.startsWith('You compare') ? { problems: [] } : { papers: [] };
}

const file = (...names) => path.join(dir, ...names);
function writeJson(name, value) {
  fs.mkdirSync(path.dirname(file(name)), { recursive: true });
  fs.writeFileSync(file(name), JSON.stringify(value));
}

/** A run that `choose` has finished. */
function makeChosen(name) {
  writeJson(`reports/runs/${name}/papers/01.json`, {
    source: 'app',
    from: DAY,
    through: DAY,
    isComplete: true,
    gaps: [],
    categories: ['astro-ph.GA'],
    papers: IDS.map((id) => ({ id, title: `Title of ${id}`, authors: ['A'], abstract: 'Text.' })),
  });
  writeJson(
    `reports/runs/${name}/grades/01.json`,
    IDS.map((id) => [id, 8, 5, 'Core topic'])
  );
  writeJson(`reports/runs/${name}/choice.json`, {
    order: IDS,
    read: IDS.slice(0, 2),
    ungraded: [],
    gaps: [],
  });
  writeJson(`reports/runs/${name}/status.json`, { state: 'chosen' });
}

/** Without them, a run waits 15 seconds between two pages of arXiv. */
function saveTexts(name) {
  for (const id of IDS) {
    writeJson(`reports/runs/${name}/text/${id}.json`, { figures: [], html: true });
    fs.writeFileSync(file(`reports/runs/${name}/text/${id}.txt`), SENTENCE);
  }
}

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aparture-app-'));
  calls = 0;
  delay = 0;
  refusal = null;
  stopServer = await startProviderServer(async (_req, res, body) => {
    const prompt = JSON.parse(body).messages[0].content;
    const reply = answer(prompt);
    calls++;
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (refusal) {
      res.writeHead(refusal);
      return res.end();
    }
    const content = typeof reply === 'string' ? reply : JSON.stringify(reply);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        choices: [{ message: { content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: Math.ceil(prompt.length / 4), completion_tokens: 10 },
      })
    );
  });
  fs.writeFileSync(
    file('arxiv.mjs'),
    `globalThis.fetch = async () => new Response(${JSON.stringify(PAGE)});`
  );
  writeJson('memory/config.json', CONFIG);
  fs.writeFileSync(file('memory/profile.md'), 'I study stellar streams.\n');
  vi.stubEnv('ACCESS_PASSWORD', 'pw');
  vi.stubEnv('APARTURE_REPORTS_DIR', file('reports'));
  vi.stubEnv('APARTURE_MEMORY_DIR', file('memory'));
  vi.stubEnv('APARTURE_LLM_URL', PROVIDERS['own-server'].baseUrl);
  vi.stubEnv('APARTURE_LLM_CONTEXT', '1000000');
  // For the processes that the route starts.
  vi.stubEnv('NODE_OPTIONS', `--import ${file('arxiv.mjs')}`);
  vi.stubEnv('NODE_ENV', 'development');
});

afterEach(async () => {
  await stopServer();
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function call(req) {
  const res = {};
  await handler(req, {
    status(code) {
      res.status = code;
      return this;
    },
    json(body) {
      res.body = body;
    },
  });
  return res;
}
const headers = { 'x-aparture-password': encodePasswordHeader('pw') };
const get = (query) => call({ method: 'GET', headers, query });
const post = (body) => call({ method: 'POST', headers: {}, body: { password: 'pw', ...body } });
const newest = async () => (await get({ view: 'runs' })).body.runs[0];

async function waitFor(state) {
  let run;
  for (let tries = 0; tries < 200; tries++) {
    run = await newest();
    if (run?.state === state) return run;
    if (run?.state === 'stopped') break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const log = fs.readFileSync(file('reports/runs', run.name, 'log.txt'), 'utf8');
  throw new Error(`The run is ${JSON.stringify(run)}.\n${log}`);
}

describe('/api/daily', () => {
  it('reads the papers that the reader chose, and serves the page', async () => {
    makeChosen('2026-12-26');
    const { body } = await get({ view: 'choice', name: '2026-12-26' });
    expect(body.papers.map(({ isChosen }) => isChosen)).toEqual([true, true, false]);
    expect(body.papers[0]).toMatchObject({ title: `Title of ${IDS[0]}`, fit: 8, strength: 5 });

    const started = await post({
      action: 'read',
      name: '2026-12-26',
      ids: [IDS[2], 'other'],
      limit: 5,
    });
    expect(started).toMatchObject({ status: 200, body: { runs: [{ state: 'running' }] } });
    const run = await waitFor('finished');
    expect(run).toMatchObject({ run: DAY, headline: 'Streams are wider', spent: 0 });
    expect((await get({ view: 'briefings' })).body.briefings).toEqual([
      { run: DAY, headline: 'Streams are wider', screened: 3, spent: 0 },
    ]);
    const page = await get({ view: 'page', run: DAY });
    expect(page.body.file).toBe(run.file);
    expect(page.body.html).toContain(`About ${IDS[2]}`);
    expect(page.body.html).not.toContain(`About ${IDS[0]}`);

    const text = `My reactions to the aparture briefing of ${DAY}, run ${DAY}:\nstar 1 (${IDS[2]})\nhello`;
    const first = await post({ action: 'react', text });
    expect(first.body).toEqual({ added: 1, notNew: 0, unread: ['hello'], edit: null });
    expect((await post({ action: 'react', text })).body).toMatchObject({ added: 0, notNew: 1 });
    const saved = fs.readFileSync(file('memory/feedback.jsonl'), 'utf8').trim().split('\n');
    expect(saved.map(JSON.parse)).toEqual([
      expect.objectContaining({ run: DAY, source: 'page', type: 'star', id: IDS[2] }),
    ]);
    const podcast = (await get({ view: 'podcast', run: DAY })).body;
    expect(podcast.papers).toMatchObject([
      { arxivId: IDS[2], fullReport: expect.stringContaining(SENTENCE) },
    ]);
    expect(podcast.papers[0].engagement.starred).toBe(true);

    // A page that is gone is built again from what the memory folder keeps.
    fs.rmSync(run.file);
    const rebuilt = await get({ view: 'page', run: DAY });
    expect(rebuilt.body.html).toContain(`About ${IDS[2]}`);
    expect(rebuilt.body.file).toBeUndefined();
  }, 40_000);

  it('writes a briefing when no paper is to be read, or none fits', async () => {
    makeChosen('2026-12-25');
    await post({ action: 'read', name: '2026-12-25', ids: [], limit: 5 });
    await waitFor('finished');
    const page = await get({ view: 'page', run: DAY });
    expect(page.body.html).toContain(IDS[0]);

    makeChosen('2026-12-26');
    const choice = { order: [], read: [], ungraded: [], gaps: [] };
    writeJson('reports/runs/2026-12-26/choice.json', choice);
    await post({ action: 'read', name: '2026-12-26', ids: [], limit: 5 });
    expect((await waitFor('finished')).headline).toBe('No new paper matched your profile');
  }, 40_000);

  it('stops a run on request, and goes on with it later', async () => {
    delay = 1500;
    makeChosen('2026-12-26');
    saveTexts('2026-12-26');
    const ask = { action: 'start', command: 'brief', name: '2026-12-26', limit: 5 };
    expect((await post(ask)).status).toBe(200);
    expect((await post(ask)).body.error).toContain('is still going');
    while (calls === 0) await new Promise((resolve) => setTimeout(resolve, 50));
    const stopping = await post({ action: 'stop', name: '2026-12-26' });
    expect(stopping.body.runs[0].state).toBe('stopping');
    expect(await waitFor('stopped')).toMatchObject({
      message: 'You stopped the run.',
      goal: 'finished',
    });
    // The two open calls were paid for, so their notes are kept.
    expect(calls).toBe(2);
    delay = 0;
    await post(ask);
    await waitFor('finished');
    expect(calls).toBe(5);
  }, 40_000);

  it('stops a harvest that hangs, and remembers that the reader wants to choose', async () => {
    const hang = `globalThis.fetch = (_url, { signal } = {}) => new Promise((_resolve, reject) =>
      signal?.addEventListener('abort', () => reject(signal.reason)));`;
    fs.writeFileSync(file('arxiv.mjs'), hang);
    const start = { action: 'start', command: 'choose', limit: 5, latestOnly: true };
    // Two tabs at once start one run.
    const both = await Promise.all([post(start), post(start)]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    const { name } = await newest();
    await post({ action: 'stop', name });
    expect(await waitFor('stopped')).toMatchObject({
      message: 'You stopped the run.',
      goal: 'chosen',
      latestOnly: true,
    });

    // The same after a crash.
    await post({ ...start, name });
    const pid = Number(
      fs
        .readFileSync(file(`reports/runs/${name}/lock`), 'utf8')
        .trim()
        .split(/\s+/)[0]
    );
    process.kill(pid, 'SIGKILL');
    expect(await waitFor('stopped')).toMatchObject({
      message: 'It ended without a message.',
      goal: 'chosen',
    });
  }, 40_000);

  it('stops between two tries of a call', async () => {
    refusal = 503;
    makeChosen('2026-12-26');
    saveTexts('2026-12-26');
    await post({ action: 'start', command: 'brief', name: '2026-12-26', limit: 5 });
    while (calls < 2) await new Promise((resolve) => setTimeout(resolve, 50));
    await post({ action: 'stop', name: '2026-12-26' });
    expect((await waitFor('stopped')).message).toBe('You stopped the run.');
    expect(calls).toBeLessThan(6);
  }, 40_000);

  it('keeps the choice of a run whose process cannot start', async () => {
    makeChosen('2026-12-26');
    vi.stubEnv('NODE_OPTIONS', `--import ${file('missing.mjs')}`);
    const { body } = await post({
      action: 'start',
      command: 'brief',
      name: '2026-12-26',
      limit: 5,
    });
    expect(body.error).toContain('exit code 1');
    expect((await newest()).state).toBe('chosen');
  });

  it('lists the other runs beside a damaged one and a file', async () => {
    for (const name of ['2026-12-09', '2026-12-26', '2026-12-26-2', 'test']) makeChosen(name);
    fs.writeFileSync(file('reports/runs/2026-12-26/run.json'), '');
    fs.writeFileSync(file('reports/runs/notes'), 'mine');
    writeJson('reports/runs/test/draft.json', { step: 'written' });
    // A lock without a number for this long belongs to no process.
    fs.writeFileSync(file('reports/runs/2026-12-26-2/lock'), '');
    fs.utimesSync(file('reports/runs/2026-12-26-2/lock'), 1, 1);
    const { runs } = (await get({ view: 'runs' })).body;
    expect(runs[3].goal).toBe('finished');
    expect(runs.map(({ name, state }) => [name, state])).toEqual([
      ['2026-12-26-2', 'chosen'],
      ['2026-12-26', 'stopped'],
      ['2026-12-09', 'chosen'],
      ['test', 'stopped'],
    ]);
  });

  it('starts in a folder of its own, and shows why a run stopped', async () => {
    makeChosen(localDateStr());
    writeJson('memory/config.json', { ...CONFIG, categories: ['math'] });
    const { body } = await post({ action: 'start', command: 'choose', limit: 5 });
    expect(body.runs[0].name).toBe(`${localDateStr()}-2`);
    const run = await waitFor('stopped');
    expect(run.goal).toBe('chosen');
    expect(run.message).toContain(': math.');
  }, 40_000);

  it('refuses a wrong password, an unknown request, and a run outside the folder', async () => {
    expect((await call({ method: 'GET', headers: {}, query: {} })).status).toBe(401);
    expect((await get({ view: 'constructor' })).status).toBe(400);
    expect((await get({ view: 'choice', name: '../memory' })).status).toBe(409);
    for (const run of ['../runs', '../../reports', DAY]) {
      expect((await get({ view: 'page', run })).status).toBe(409);
      expect((await get({ view: 'podcast', run })).status).toBe(409);
    }
    expect((await post({ action: 'start', command: 'brief', limit: 0 })).status).toBe(409);
    fs.rmSync(file('memory/profile.md'));
    expect((await get({ view: 'runs' })).body).toEqual({ missing: 'profile', runs: [] });
    const refused = await post({ action: 'start', command: 'brief', limit: 5 });
    expect(refused.body.error).toContain('no profile');
    fs.writeFileSync(file('memory/profile.md'), 'I study stellar streams.\n');
    writeJson('memory/config.json', { ...CONFIG, categories: [] });
    expect((await get({ view: 'runs' })).body.missing).toBe('categories');
    expect((await post({ action: 'start', command: 'brief', limit: 5 })).status).toBe(409);
  });
});
