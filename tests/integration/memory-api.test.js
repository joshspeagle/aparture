// The memory folder through /api/memory. That the agent skill accepts what is
// written here is checked in tests/skill/test_app_folder.py.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import dailyHandler from '../../pages/api/daily.js';
import handler from '../../pages/api/memory.js';
import { choose, openRun } from '../../lib/daily/run.js';
import { getMemoryDir } from '../../lib/memory/folder.js';
import { saveRun } from '../../lib/memory/saveRun.js';
import { localDateStr } from '../../lib/dates.js';
import { BLANK_PROFILE_TEMPLATE } from '../../lib/profile/starterTemplates.js';

let dir;

beforeEach(async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'aparture-memory-'));
  dir = path.join(parent, 'memory');
  process.env.APARTURE_MEMORY_DIR = dir;
  process.env.APARTURE_REPORTS_DIR = path.join(parent, 'reports');
  process.env.ACCESS_PASSWORD = 'test-pw';
});

afterEach(async () => {
  delete process.env.APARTURE_MEMORY_DIR;
  delete process.env.APARTURE_REPORTS_DIR;
  delete process.env.ACCESS_PASSWORD;
  await fs.rm(path.dirname(dir), { recursive: true, force: true });
});

async function call(method, body, password = 'test-pw', query = {}, route = handler) {
  const answer = {};
  const res = {
    status(code) {
      answer.status = code;
      return this;
    },
    json(data) {
      Object.assign(answer, data);
      return this;
    },
  };
  await route({ method, body, query, headers: { 'x-aparture-password': password } }, res);
  return answer;
}

const star = {
  type: 'star',
  arxivId: '2606.00001',
  timestamp: Date.parse('2026-06-02T13:00:00Z'),
  briefingDate: '2026-06-02',
};
const post = (action, fields) => call('POST', { password: 'test-pw', action, ...fields });
const copy = (fields) =>
  post('copy', {
    profile: 'I study stars.',
    notes: [],
    events: [star],
    categories: ['astro-ph.SR'],
    unsaved: [],
    ...fields,
  });
const read = (name) => fs.readFile(path.join(dir, name), 'utf8');
const reactions = async () => (await read('feedback.jsonl')).trim().split('\n').map(JSON.parse);
async function addRun(id, form) {
  await fs.mkdir(path.join(dir, 'runs', id), { recursive: true });
  await fs.writeFile(path.join(dir, 'runs', id, 'run.json'), JSON.stringify({ run: id, form }));
}

describe('a first copy', () => {
  it('makes the folder', async () => {
    expect((await call('GET')).memory).toMatchObject({ dir, exists: false, profile: '' });
    const notes = [{ scope: 'writing', text: 'Lead with the result' }];
    const { status, copied, memory } = await copy({ notes });
    expect(status).toBe(200);
    expect(copied).toEqual({
      profile: 'added',
      categories: true,
      briefings: { added: 0, unread: [] },
      notes: { added: 1, leftOut: 0 },
      reactions: { added: 1, notNew: 0 },
    });
    expect(memory).toMatchObject({ exists: true, runs: 0, reactions: 1 });
    expect(JSON.parse(await read('config.json'))).toEqual({
      format: 1,
      categories: ['astro-ph.SR'],
      fullReads: 12,
    });
    expect(await read('profile.md')).toBe('I study stars.\n');
    expect(await read('learned.md')).toBe(
      '## Selection\n\n## Writing\n\n- Lead with the result\n\n## Podcast\n'
    );
  });

  it.each(['', BLANK_PROFILE_TEMPLATE])('asks for a profile first (%#)', async (profile) => {
    expect(await copy({ profile })).toMatchObject({ status: 409, error: /profile first/ });
    await expect(fs.access(dir)).rejects.toThrow();
  });

  it('asks for categories first', async () => {
    expect(await copy({ categories: [] })).toMatchObject({
      status: 409,
      error: /categories first/,
    });
  });

  it('finishes one that was cut off after the settings', async () => {
    await fs.mkdir(dir);
    await fs.writeFile(path.join(dir, 'config.json'), '{"format": 1, "categories": []}');
    expect((await copy()).copied.profile).toBe('added');
    expect(await read('learned.md')).toContain('## Selection');
  });
});

describe('a folder that has content', () => {
  it('takes the categories of the browser when it has none of its own', async () => {
    await post('save', { file: 'profile.md', text: 'I study stars.', before: '' });
    expect((await copy()).copied).toMatchObject({ profile: 'same', categories: true });
    await copy({ categories: ['stat.ME'] });
    expect(JSON.parse(await read('config.json')).categories).toEqual(['astro-ph.SR']);
  });

  it('keeps the headings of the rules when the reader empties them', async () => {
    await copy();
    const text = '## Selection\n\n- No benchmarks\n';
    const before = await read('learned.md');
    await post('save', { file: 'learned.md', text, before });
    await post('save', { file: 'learned.md', text: ' ', before: text });
    expect(await read('learned.md')).toBe(before);
  });

  it('gets nothing twice', async () => {
    const notes = [{ scope: 'selection', text: 'No benchmarks' }];
    await copy({ notes });
    const { copied } = await copy({ notes });
    expect(copied).toEqual({
      profile: 'same',
      categories: false,
      briefings: { added: 0, unread: [] },
      notes: { added: 0, leftOut: 0 },
      reactions: { added: 0, notNew: 1 },
    });
    expect(await reactions()).toHaveLength(1);
  });

  it('takes in the last of several reactions to a paper, whatever their order', async () => {
    const dismiss = { ...star, type: 'dismiss', timestamp: star.timestamp + 1000 };
    await copy({ events: [dismiss, star] });
    expect((await reactions()).map((r) => r.type)).toEqual(['star', 'unstar', 'dismiss']);
  });

  it('gets everything once from two copies at the same time', async () => {
    await copy({ events: [] });
    const comment = { type: 'general-comment', text: 'Shorter', timestamp: star.timestamp };
    const note = (text) => ({ scope: 'selection', text });
    await Promise.all([
      copy({ events: [comment], notes: [note('No benchmarks')] }),
      copy({ events: [comment], notes: [note('Prefer code')] }),
    ]);
    expect(await reactions()).toHaveLength(1);
    expect(await read('learned.md')).toMatch(/- No benchmarks\n- Prefer code\n/);
  });

  it('keeps its own profile until the reader asks to replace it', async () => {
    await copy();
    expect((await copy({ profile: 'I study dust.' })).copied.profile).toBe('kept');
    expect(await read('profile.md')).toBe('I study stars.\n');

    const replace = { profile: 'I study dust.', replaceProfile: true };
    expect((await copy(replace)).copied.profile).toBe('replaced');
    await copy({ ...replace, profile: 'I study gas.' });
    expect(await read('profile.md')).toBe('I study gas.\n');
    const day = localDateStr();
    expect(await read(`profile-history/${day}.md`)).toBe('I study stars.\n');
    expect(await read(`profile-history/${day}-2.md`)).toBe('I study dust.\n');
  });

  it('has the same profile when only the line ends differ', async () => {
    await copy({ profile: 'One.\r\nTwo.' });
    const again = { profile: 'One.\r\nTwo.', replaceProfile: true };
    expect((await copy(again)).copied.profile).toBe('same');
  });

  it('never loses its profile to an unfilled template', async () => {
    await copy();
    const template = { profile: BLANK_PROFILE_TEMPLATE, replaceProfile: true };
    expect((await copy(template)).copied.profile).toBe('kept');
  });

  it("counts the rules under a note's own heading alone", async () => {
    await copy();
    const retired = Array.from({ length: 12 }, (_, i) => `- Rule ${i}\n`).join('');
    await fs.writeFile(path.join(dir, 'learned.md'), `## Selection\n\n## Retired\n\n${retired}`);
    const { copied } = await copy({ notes: [{ scope: 'selection', text: 'Rule 3' }] });
    expect(copied.notes).toEqual({ added: 1, leftOut: 0 });
    expect(await read('learned.md')).toMatch(/^## Selection\n\n- Rule 3\n\n## Retired\n/);
  });

  it('gets a note once that was cut inside an emoji', async () => {
    const notes = [{ scope: 'writing', text: `${'x'.repeat(279)}\u{1F600}` }];
    await copy({ notes });
    expect((await copy({ notes })).copied.notes.added).toBe(0);
  });

  it("keeps the reader's own text in learned.md, and stops at 12 rules a heading", async () => {
    await copy();
    const own =
      '\uFEFF# My rules\r\n\r\n## Selection\r\n- Mine\r\n\r\nA remark.\r\n\r\n## Writing\r\n';
    await fs.writeFile(path.join(dir, 'learned.md'), own);
    const notes = Array.from({ length: 13 }, (_, i) => ({ scope: 'selection', text: `Rule ${i}` }));
    const { copied } = await copy({ notes: [...notes, { scope: 'podcast', text: 'Two hosts' }] });
    expect(copied.notes).toEqual({ added: 12, leftOut: 2 });
    const text = await read('learned.md');
    expect(text).toMatch(/^# My rules\n\n## Selection\n- Mine\n\nA remark\.\n- Rule 0\n/);
    expect(text).toMatch(/- Rule 10\n\n## Writing\n\n## Podcast\n\n- Two hosts\n$/);
  });

  it('adds reactions after a last line that was cut off', async () => {
    await copy({ events: [] });
    await fs.writeFile(path.join(dir, 'feedback.jsonl'), '{"at": "2026-0');
    await copy();
    expect((await read('feedback.jsonl')).split('\n')[1]).toContain('"star"');
    expect((await call('GET')).memory.reactions).toBe(1);
  });

  it.each([
    [[['2026-06-02', 'loaded']], '2026-06-02'],
    [[['2026-06-02', 'skill']], null],
    [
      [
        ['2026-06-02', 'loaded'],
        ['2026-06-02-2', 'loaded'],
      ],
      null,
    ],
  ])('names the run of a reaction when the runs %j show it', async (runs, expected) => {
    await copy({ events: [] });
    for (const run of runs) await addRun(...run);
    await fs.mkdir(path.join(dir, 'runs', '2026-06-03')); // did not finish
    const { memory } = await copy();
    expect((await reactions())[0].run).toBe(expected);
    expect(memory).toMatchObject({ runs: runs.length, newestRun: runs.at(-1)[0] });
  });
});

describe('what the reader changes in the app', () => {
  const save = (file, text, before) => post('save', { file, text, before });

  it('makes the folder with the first profile, and the categories come later', async () => {
    const { memory } = await save('profile.md', ' I study stars. ', '');
    expect(memory).toMatchObject({ exists: true, profile: 'I study stars.\n', history: [] });
    expect(memory.settings).toEqual({ categories: [], fullReads: 12, models: {} });
    await post('settings', { categories: ['stat.ME'] });
    expect(JSON.parse(await read('config.json')).categories).toEqual(['stat.ME']);
  });

  it('refuses a save when the file changed since it was opened', async () => {
    await copy();
    await fs.writeFile(path.join(dir, 'profile.md'), 'Changed by the skill.\n');
    expect(await save('profile.md', 'I study dust.', 'I study stars.\n')).toMatchObject({
      status: 409,
      error: /profile\.md has changed since you opened it/,
    });
    expect(await read('profile.md')).toBe('Changed by the skill.\n');
    // The same text twice, as from two tabs, is no conflict.
    const again = await save('profile.md', 'Changed by the skill.', 'I study stars.\n');
    expect(again).toMatchObject({ status: 200, memory: { history: [] } });
  });

  it('keeps every earlier profile, and shows them by name alone', async () => {
    await copy();
    const day = localDateStr();
    await save('profile.md', 'I study dust.', 'I study stars.\n');
    const { memory } = await save('profile.md', 'I study gas.', 'I study dust.\n');
    expect(memory.history).toEqual([`${day}-2`, day]);
    const earlier = (profile) => call('GET', undefined, 'test-pw', { profile });
    expect((await earlier(day)).text).toBe('I study stars.\n');
    expect((await earlier(`${day}-2`)).text).toBe('I study dust.\n');
    for (const name of ['../profile', '../config.json', `${day}.md`, 'constructor']) {
      expect(await earlier(name)).toEqual({ status: 409, error: 'There is no such profile.' });
    }
  });

  it('writes no other file, and no empty profile', async () => {
    await copy();
    const before = await read('config.json');
    for (const file of ['config.json', '../thesis.md', 'constructor']) {
      expect(await save(file, 'x', '')).toMatchObject({ status: 409, error: /no such file/ });
    }
    expect((await save('profile.md', ' ', 'I study stars.\n')).error).toMatch(/profile first/);
    expect(await read('config.json')).toBe(before);
    expect(await read('profile.md')).toBe('I study stars.\n');
  });

  it('changes one setting, and keeps the rest of config.json', async () => {
    await copy();
    const config = { ...JSON.parse(await read('config.json')), ownSetting: 'https://example.org' };
    config.models = { reading: 'claude-opus-5.6', writing: 'claude-opus-5.6' };
    await fs.writeFile(path.join(dir, 'config.json'), JSON.stringify(config));
    const models = { reading: 'gemini-helium', writing: '' };
    expect((await post('settings', { models })).status).toBe(200);
    expect(JSON.parse(await read('config.json'))).toEqual({
      ...config,
      models: { reading: 'gemini-helium' },
    });
  });

  it.each([
    [{ categories: ['math'] }],
    [{ categories: 'stat.ME' }],
    [{ fullReads: 0 }],
    [{ models: { reading: 'no-such-model' } }],
  ])('refuses the settings %j', async (change) => {
    await copy();
    const before = await read('config.json');
    const { status, error } = await post('settings', change);
    expect(status).toBeGreaterThanOrEqual(400);
    expect(error).toBeTruthy();
    expect(await read('config.json')).toBe(before);
  });
});

it('names the newest run by its number', async () => {
  await copy();
  for (const n of ['', '-10', '-2']) await addRun(`2026-06-02${n}`, 'loaded');
  expect((await call('GET')).memory).toMatchObject({ runs: 3, newestRun: '2026-06-02-10' });
});

it('finds a folder below the home folder', () => {
  process.env.APARTURE_MEMORY_DIR = '~/notes/aparture-memory';
  expect(getMemoryDir()).toBe(path.join(os.homedir(), 'notes', 'aparture-memory'));
});

describe('the place of the folder', () => {
  const named = () => path.join(os.homedir(), '.aparture', 'memory-folder');
  afterEach(() => fs.rm(path.dirname(named()), { recursive: true, force: true }));

  it('is saved for the app and the skill, and used from then on', async () => {
    await copy();
    delete process.env.APARTURE_MEMORY_DIR;
    expect(getMemoryDir()).toBe(path.resolve('aparture-memory'));
    const { status, memory } = await post('place', { folder: ` ${dir} ` });
    expect(status).toBe(200);
    expect(memory).toMatchObject({ dir, isNamed: true, isFixed: false, exists: true });
    expect(await fs.readFile(named(), 'utf8')).toBe(`${dir}\n`);
    expect(getMemoryDir()).toBe(dir);
  });

  it('has to be a memory folder', async () => {
    await fs.mkdir(path.join(path.dirname(dir), 'thesis'));
    for (const folder of ['aparture-memory', path.join(path.dirname(dir), 'thesis'), '', 5]) {
      expect((await post('place', { folder })).status, String(folder)).toBe(409);
    }
    await expect(fs.access(named())).rejects.toThrow();
  });

  it('cannot differ from the setting in .env.local, or be a file', async () => {
    await copy();
    const other = path.join(path.dirname(dir), 'other');
    await fs.cp(dir, other, { recursive: true });
    const refused = await post('place', { folder: other });
    expect(refused).toMatchObject({ status: 409, error: expect.stringMatching(/env\.local/) });
    delete process.env.APARTURE_MEMORY_DIR;
    const file = await post('place', { folder: path.join(dir, 'profile.md') });
    expect(file).toMatchObject({ status: 409, error: expect.stringMatching(/no memory folder/) });
    await expect(fs.access(named())).rejects.toThrow();
  });

  it('cannot change in the middle of a run to a folder that is behind', async () => {
    const runDir = path.join(path.dirname(dir), 'run');
    await fs.mkdir(path.join(runDir, 'papers'), { recursive: true });
    const day = { source: 'app', covered: '2026-12-20', papers: [] };
    await fs.writeFile(path.join(runDir, 'papers', '01.json'), JSON.stringify(day));
    await expect(choose({ memoryDir: dir, runDir, config: {} }, {})).rejects.toThrow(/began with/);
  });

  it('gets no new folder when the named one is missing', async () => {
    await copy();
    await post('place', { folder: dir });
    delete process.env.APARTURE_MEMORY_DIR;
    await fs.rename(dir, `${dir}-moved`);
    expect((await call('GET')).memory).toMatchObject({ exists: false, isNamed: true });
    const { status, error } = await post('settings', { fullReads: 3 });
    expect(status).toBe(409);
    expect(error).toMatch(/is missing/);
    await expect(openRun({ memoryDir: dir, runDir: dir })).rejects.toThrow(/is missing/);
    for (const view of ['runs', 'briefings']) {
      const answer = await call('GET', undefined, 'test-pw', { view }, dailyHandler);
      expect(answer.status, view).toBe(409);
      expect(answer.error).toMatch(/is missing/);
    }
    await expect(fs.access(dir)).rejects.toThrow();
  });

  it('is not made again by a run that ends after the folder has moved', async () => {
    await copy();
    await fs.rename(dir, `${dir}-moved`);
    const run = { run: '2026-12-24', key: 'k', coveredThrough: '2026-12-24' };
    const parts = { papers: [], notes: new Map(), briefing: {} };
    await expect(saveRun(dir, run, parts)).rejects.toThrow(/is missing, so the run was not saved/);
    await expect(fs.access(dir)).rejects.toThrow();
  });

  it.each(['aparture-memory', null])('is refused when its file is unusable: %s', async (text) => {
    await fs.mkdir(text ? path.dirname(named()) : named(), { recursive: true });
    if (text) await fs.writeFile(named(), text);
    delete process.env.APARTURE_MEMORY_DIR;
    const { status, error } = await call('GET');
    expect(status).toBe(409);
    expect(error).toMatch(/memory-folder/);
    // A setting comes first, whatever the file holds.
    process.env.APARTURE_MEMORY_DIR = dir;
    await copy();
    expect((await call('GET')).memory).toMatchObject({ isNamed: false, exists: true });
    // Naming a folder is the way out, unless the file itself is a folder.
    delete process.env.APARTURE_MEMORY_DIR;
    expect((await post('place', { folder: dir })).status).toBe(text ? 200 : 500);
  });
});

it('counts a folder with only hidden and temporary files as empty', async () => {
  await fs.mkdir(dir);
  for (const name of ['.DS_Store', 'config.json.1.2.x.tmp']) {
    await fs.writeFile(path.join(dir, name), '');
  }
  expect((await copy()).status).toBe(200);
});

describe('requests that are refused', () => {
  it.each([
    ['another format', 'config.json', '{"categories": []}', /another version/],
    ['broken settings', 'config.json', '{', /not valid JSON/],
    ['other files', 'thesis.txt', 'x', /no config\.json/],
  ])('a folder with %s', async (_, name, text, error) => {
    await fs.mkdir(dir);
    await fs.writeFile(path.join(dir, name), text);
    for (const answer of [await copy(), await call('GET')]) {
      expect(answer.status).toBe(409);
      expect(answer.error).toMatch(error);
    }
    expect(await fs.readdir(dir)).toEqual([name]);
  });

  it('a wrong password, a missing field, and another method', async () => {
    expect((await copy({ password: 'no' })).status).toBe(401);
    expect(await call('GET', undefined, 'no')).toEqual({ status: 401, error: 'Invalid password' });
    expect(await copy({ events: undefined })).toMatchObject({
      status: 409,
      error: /needs profile/,
    });
    expect((await post('constructor')).status).toBe(400);
    expect((await call('DELETE')).status).toBe(405);
    await expect(fs.access(dir)).rejects.toThrow();
  });
});
