// The memory folder through /api/memory. That the agent skill accepts what is
// written here is checked in tests/skill/test_app_folder.py.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import handler from '../../pages/api/memory.js';
import { getMemoryDir } from '../../lib/memory/folder.js';
import { localDateStr } from '../../lib/dates.js';
import { BLANK_PROFILE_TEMPLATE } from '../../lib/profile/starterTemplates.js';

let dir;

beforeEach(async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'aparture-memory-'));
  dir = path.join(parent, 'memory');
  process.env.APARTURE_MEMORY_DIR = dir;
  process.env.ACCESS_PASSWORD = 'test-pw';
});

afterEach(async () => {
  delete process.env.APARTURE_MEMORY_DIR;
  delete process.env.ACCESS_PASSWORD;
  await fs.rm(path.dirname(dir), { recursive: true, force: true });
});

async function call(method, body, password = 'test-pw') {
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
  await handler({ method, body, headers: { 'x-aparture-password': password } }, res);
  return answer;
}

const star = {
  type: 'star',
  arxivId: '2606.00001',
  timestamp: Date.parse('2026-06-02T13:00:00Z'),
  briefingDate: '2026-06-02',
};
const copy = (fields) =>
  call('POST', {
    password: 'test-pw',
    profile: 'I study stars.',
    notes: [],
    events: [star],
    categories: ['astro-ph.SR'],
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
    expect((await call('GET')).folder).toEqual({ dir, exists: false });
    const notes = [{ scope: 'writing', text: 'Lead with the result' }];
    const { status, copied, folder } = await copy({ notes });
    expect(status).toBe(200);
    expect(copied).toEqual({
      profile: 'added',
      notes: { added: 1, leftOut: 0 },
      reactions: { added: 1, notNew: 0 },
    });
    expect(folder).toMatchObject({ exists: true, runs: 0, reactions: 1 });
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
  it('gets nothing twice', async () => {
    const notes = [{ scope: 'selection', text: 'No benchmarks' }];
    await copy({ notes });
    const { copied } = await copy({ notes });
    expect(copied).toEqual({
      profile: 'same',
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
    expect((await call('GET')).folder.reactions).toBe(1);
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
    const { folder } = await copy();
    expect((await reactions())[0].run).toBe(expected);
    expect(folder).toMatchObject({ runs: runs.length, newestRun: runs.at(-1)[0] });
  });
});

it('names the newest run by its number', async () => {
  await copy();
  for (const n of ['', '-10', '-2']) await addRun(`2026-06-02${n}`, 'loaded');
  expect((await call('GET')).folder).toMatchObject({ runs: 3, newestRun: '2026-06-02-10' });
});

it('finds a folder below the home folder', () => {
  process.env.APARTURE_MEMORY_DIR = '~/notes/aparture-memory';
  expect(getMemoryDir()).toBe(path.join(os.homedir(), 'notes', 'aparture-memory'));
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
    expect((await copy({ events: undefined })).status).toBe(400);
    expect((await call('DELETE')).status).toBe(405);
    await expect(fs.access(dir)).rejects.toThrow();
  });
});
