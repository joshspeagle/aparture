// The steps of a daily run against a stand-in for the model.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { choosePapers } from '../../../lib/daily/choose.js';
import { fetchNew } from '../../../lib/daily/fetchNew.js';
import { abortError } from '../../../lib/abort.js';
import { withRunLock } from '../../../lib/daily/files.js';
import { gradePapers } from '../../../lib/daily/grade.js';
import { shuffled } from '../../../lib/daily/papers.js';
import { readerText } from '../../../lib/daily/run.js';
import { skillRules } from '../../../lib/daily/skillRules.js';
import { NOTES_HEADING } from '../../../lib/profile/editorialNotes.js';

const paper = (n) => ({
  id: `2612.${String(n).padStart(5, '0')}`,
  title: `Title ${n}`,
  authors: ['A. Author'],
  categories: ['stat.ME'],
  abstract: `Abstract ${n}.`,
});
const papers = (count) => Array.from({ length: count }, (_, i) => paper(i + 1));
const shownIn = (prompt) =>
  [...prompt.matchAll(/<paper index="(\d+)">\nTitle (\d+)/g)].map(([, index, n]) => ({
    index: Number(index),
    n: Number(n),
  }));
const failure = (fields) => Object.assign(new Error('failed'), fields);
const shared = { model: 'm', reader: 'My profile', recall: () => [], seed: '2026-12-22' };

describe('gradePapers', () => {
  let folder;
  beforeEach(() => (folder = fs.mkdtempSync(path.join(os.tmpdir(), 'grades-'))));
  afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

  const row = ({ index, n }) => ({ paperIndex: index, reason: `r${n}`, fit: 5, strength: 5 });
  const grade = (count, ask) => gradePapers(papers(count), { ...shared, folder, ask });

  it('asks again for the papers that a reply leaves out', async () => {
    const ask = vi.fn(async ({ prompt }) => {
      const shown = shownIn(prompt);
      return { grades: (shown.length === 5 ? shown.slice(1) : shown).map(row) };
    });
    const { grades, ungraded } = await grade(5, ask);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(shownIn(ask.mock.calls[1][0].prompt)).toHaveLength(1);
    expect(grades.size).toBe(5);
    expect(ungraded).toEqual([]);
  });

  it('keeps the reason for Strength, and reads a file without one', async () => {
    fs.writeFileSync(path.join(folder, '01.json'), JSON.stringify([[paper(1).id, 2, 5, 'Old']]));
    const { grades } = await grade(2, async ({ prompt }) => ({
      grades: shownIn(prompt).map((shown) => ({ ...row(shown), strengthReason: ' One data set ' })),
    }));
    expect([1, 2].map((n) => grades.get(paper(n).id).strengthReason)).toEqual(['', 'One data set']);
  });

  it('puts each grade on its own paper', async () => {
    const { grades } = await grade(5, async ({ prompt }) => ({
      grades: shownIn(prompt).map(row).reverse(),
    }));
    for (const [id, { reason }] of grades) expect(paper(Number(reason.slice(1))).id).toBe(id);
  });

  it.each([
    ['declines one', { code: 'CONTENT_REFUSAL' }],
    ['cuts the reply off for one', { code: 'OUTPUT_TRUNCATED' }],
    ['finds the request too long', { status: 413 }],
    ['takes too long', { code: 'MODEL_TIMEOUT' }],
  ])('leaves out a single paper when the model %s', async (_what, error) => {
    const { grades, ungraded } = await grade(8, async ({ prompt }) => {
      const shown = shownIn(prompt);
      if (shown.some(({ n }) => n === 3)) throw failure(error);
      return { grades: shown.map(row) };
    });
    expect(grades.size).toBe(7);
    expect(ungraded).toEqual([{ id: paper(3).id, why: 'failed' }]);
  });

  it('stops at any other failure and keeps what was saved', async () => {
    const run = grade(80, async ({ prompt }) => {
      const shown = shownIn(prompt);
      if (shown.some(({ n }) => n === 1)) throw failure({ status: 401 });
      return { grades: shown.map(row) };
    });
    await expect(run).rejects.toThrow('failed');
    const { grades } = await grade(80, async ({ prompt }) => {
      expect(shownIn(prompt)).toHaveLength(40);
      return { grades: shownIn(prompt).map(row) };
    });
    expect(grades.size).toBe(80);
  });

  it('stops soon when nothing can be graded', async () => {
    const answers = [
      () => Promise.reject(failure({ code: 'CONTENT_REFUSAL' })),
      async () => ({ grades: [{ paperIndex: 1, reason: 'r', fit: 11 }] }),
    ];
    for (const answer of answers) {
      const ask = vi.fn(answer);
      await expect(grade(40, ask)).rejects.toThrow('no usable grade');
      expect(ask.mock.calls.length).toBeLessThan(15);
    }
    await expect(grade(1, answers[0])).rejects.toThrow('no usable grade');
  });

  it('asks for a badly numbered group in parts', async () => {
    const { grades, ungraded } = await grade(20, async ({ prompt }) => {
      const rows = shownIn(prompt).map(row);
      // Numbers from 0 would put every grade on the wrong paper.
      const isWrong = rows.length > 5;
      return { grades: rows.map((r) => ({ ...r, paperIndex: r.paperIndex - (isWrong ? 1 : 0) })) };
    });
    expect(ungraded).toEqual([]);
    expect(grades.size).toBe(20);
    for (const [id, { reason }] of grades) expect(paper(Number(reason.slice(1))).id).toBe(id);
  });

  it('returns saved grades without calling the model when all papers are graded', async () => {
    const firstAsk = vi.fn(async ({ prompt }) => ({ grades: shownIn(prompt).map(row) }));
    await grade(3, firstAsk);
    const secondAsk = vi.fn();
    const res = await grade(3, secondAsk);
    expect(secondAsk).not.toHaveBeenCalled();
    expect(res.grades.size).toBe(3);
    expect(res.ungraded).toEqual([]);
  });
});

describe('withRunLock', () => {
  it('replaces a corrupt lock with a non-positive PID and clears a stale stop file', async () => {
    const runDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'));
    try {
      fs.writeFileSync(path.join(runDir, 'lock'), '-1');
      fs.writeFileSync(path.join(runDir, 'stop'), '');
      // Backdate lock past WRITING_MS so holderOf treats invalid PID as stale.
      const old = new Date(Date.now() - 120_000);
      fs.utimesSync(path.join(runDir, 'lock'), old, old);
      let aborted = null;
      await withRunLock({ runDir }, 'chosen', async (signal) => {
        await new Promise((r) => setTimeout(r, 60));
        aborted = signal.aborted;
        return { ok: true };
      });
      expect(aborted).toBe(false);
    } finally {
      fs.rmSync(runDir, { recursive: true, force: true });
    }
  });
});

describe('choosePapers', () => {
  const grades = new Map(
    papers(20).map(({ id }, i) => [id, { fit: 10 - i / 2, strength: 7, reason: 'r' }])
  );
  const choose = (ask, fullReads = 3) =>
    choosePapers(papers(20), grades, { ...shared, ask, fullReads });
  const ids = (...numbers) => numbers.map((n) => paper(n).id);
  const indexOf = (prompt, number) => shownIn(prompt).find(({ n }) => n === number).index;

  it('takes the order and the choice from the model, within the limits', async () => {
    const { order, read, isRanked } = await choose(async ({ prompt }) => ({
      order: shownIn(prompt)
        .sort((a, b) => b.n - a.n)
        .map(({ index }) => index),
      // Paper 14 has a Fit below 6, and the limit is three papers.
      read: [1, 2, 14, 7, 5].map((n) => indexOf(prompt, n)),
    }));
    // A Fit under 3 leaves papers 16 to 20 out.
    expect(order).toEqual(ids(15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1));
    expect(read).toEqual(ids(7, 5, 2));
    expect(isRanked).toBe(true);
  });

  it('chooses only papers that are good enough, and one paper when none is', async () => {
    const reply = async ({ prompt }) => ({
      order: shownIn(prompt)
        .sort((a, b) => a.n - b.n)
        .map(({ index }) => index),
      read: [1, 2, 3].map((n) => indexOf(prompt, n)),
    });
    const graded = (...rows) =>
      new Map(rows.map(([fit, strength], i) => [paper(i + 1).id, { fit, strength, reason: 'r' }]));
    const readOf = async (table) =>
      (await choosePapers(papers(3), table, { ...shared, ask: reply, fullReads: 3 })).read;
    expect(await readOf(graded([9.5, 6.9], [6, 7], [5.9, 9]))).toEqual(ids(2));
    expect(await readOf(graded([5.9, 9], [9.5, 6.9], [9, 6]))).toEqual(ids(2));
    expect(await readOf(graded([5.9, 9], [5, 9], [4, 9]))).toEqual([]);
  });

  it('ranks a paper that is good enough, however many others fit better', async () => {
    const many = papers(70);
    const table = new Map(many.map(({ id }) => [id, { fit: 10, strength: 6.9, reason: 'r' }]));
    table.set(paper(70).id, { fit: 6, strength: 7, reason: 'r' });
    const ask = () => Promise.reject(failure({ code: 'CONTENT_REFUSAL' }));
    const { order, read } = await choosePapers(many, table, { ...shared, ask, fullReads: 3 });
    expect([order.length, order[0], read]).toEqual([60, paper(70).id, ids(70)]);
  });

  it('orders the papers that fit by Strength when the model does not', async () => {
    const table = new Map(
      [
        [10, 4],
        [6, 6.9],
        [5.9, 9],
        [8, 6.9],
      ].map(([fit, strength], i) => [paper(i + 1).id, { fit, strength, reason: 'r' }])
    );
    const ask = () => Promise.reject(failure({ code: 'CONTENT_REFUSAL' }));
    const { order, read } = await choosePapers(papers(4), table, { ...shared, ask, fullReads: 3 });
    expect([order, read]).toEqual([ids(4, 2, 1, 3), ids(4)]);
  });

  it("does not rank or read the reader's own papers", async () => {
    const own = papers(20).map((each, i) => (i === 0 ? { ...each, own: true } : each));
    const ask = async ({ prompt }) => ({
      order: shownIn(prompt).map(({ index }) => index),
      read: [],
    });
    const { order, read } = await choosePapers(own, grades, { ...shared, ask, fullReads: 20 });
    expect(order).toHaveLength(14);
    expect([...order, ...read]).not.toContain(paper(1).id);
  });

  it('puts papers that the ranking forgot at the end', async () => {
    const ask = vi.fn(async ({ prompt }) => ({
      order: [...shownIn(prompt).map(({ index }) => index), 99, 1].filter(
        (index) => index !== indexOf(prompt, 1)
      ),
      read: [],
    }));
    const { order, read } = await choose(ask);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(order).toHaveLength(15);
    expect(order.at(-1)).toBe(paper(1).id);
    expect(read).toHaveLength(3);
  });

  it('ends when the reader stops the run before the rest of the ranking', async () => {
    const most = async ({ prompt }) => ({
      order: shownIn(prompt)
        .slice(1)
        .map(({ index }) => index),
    });
    const ask = vi.fn().mockImplementationOnce(most).mockRejectedValueOnce(abortError());
    await expect(choose(ask)).rejects.toThrow('aborted');
  });

  it.each([
    ['refuses', () => Promise.reject(failure({ code: 'CONTENT_REFUSAL' }))],
    ['answers nonsense', async () => ({ order: 'best first' })],
    [
      'counts from 0',
      async ({ prompt }) => ({
        order: shownIn(prompt).map(({ index }) => index - 1),
        read: [0, 1],
      }),
    ],
  ])('follows the grades when the model %s', async (_what, ask) => {
    expect(await choose(ask)).toEqual({
      order: ids(...papers(15).map((_, i) => i + 1)),
      read: ids(1, 2, 3),
      isRanked: false,
    });
  });

  it('keeps a good ranking when asking for the rest of it fails', async () => {
    const ask = vi
      .fn()
      .mockImplementationOnce(async ({ prompt }) => ({
        order: shownIn(prompt)
          .filter(({ n }) => n !== 1)
          .map(({ index }) => index),
        read: [indexOf(prompt, 4)],
      }))
      .mockRejectedValueOnce(failure({ status: 429 }));
    const { order, read, isRanked } = await choose(ask);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(isRanked).toBe(true);
    expect(order.at(-1)).toBe(paper(1).id);
    expect(read).toEqual(ids(4));
  });

  it('passes on failures that a later run can avoid', async () => {
    await expect(choose(() => Promise.reject(failure({ status: 401 })))).rejects.toThrow('failed');
  });

  it('calls no model when nothing fits', async () => {
    const ask = vi.fn();
    const none = await choosePapers(papers(2), new Map(), { ...shared, ask, fullReads: 3 });
    expect(none).toEqual({ order: [], read: [], isRanked: true });
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('what the models are told', () => {
  it('the reader’s rules on choosing papers, word for word', () => {
    const learned =
      '# Editorial notes\n\n## Selection\n\n- Skip surveys\n  unless they cover SBI\n\n## Writing\n\n- Short\n\n## Podcast\n';
    expect(readerText('My profile.\n', learned)).toBe(
      `My profile.\n\n${NOTES_HEADING}\n- Skip surveys\n  unless they cover SBI`
    );
    expect(readerText('My profile.\n', '## Selection\n\n## Writing\n')).toBe('My profile.');
    expect(readerText('My profile.\n', null)).toBe('My profile.');
  });

  it('the skill’s rules hold no command, file or folder', async () => {
    const rules = await skillRules('grading.md', ['Grades', 'Ranking', 'Choosing']);
    expect(rules).toContain('**Strength**');
    expect(rules).not.toMatch(/python|\.py\b|\.json|\.md\b|\bRUN\b|MEMORY/);
  });

  it('a renamed section is an error', async () => {
    await expect(skillRules('grading.md', ['Scores'])).rejects.toThrow('no section "Scores"');
  });

  it('the order of the papers depends on the seed alone', () => {
    const list = papers(30);
    expect(shuffled(list, 'a')).toEqual(shuffled(list, 'a'));
    expect(shuffled(list, 'a')).not.toEqual(shuffled(list, 'b'));
    expect(
      shuffled(list, 'a')
        .map((p) => p.id)
        .sort()
    ).toEqual(list.map((p) => p.id));
  });
});

describe('withRunLock', () => {
  let dir;
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('keeps a second run out until the first one ends', async () => {
    await withRunLock({ runDir: dir }, 'chosen', async () => {
      await expect(withRunLock({ runDir: dir }, 'chosen', async () => 1)).rejects.toThrow(
        `(${process.pid})`
      );
    });
    await expect(
      withRunLock({ runDir: dir }, 'chosen', () => Promise.reject(new Error('stopped')))
    ).rejects.toThrow('stopped');
    expect(await withRunLock({ runDir: dir }, 'chosen', async () => 2)).toBe(2);
  });

  it('takes over the lock of a process that has ended', async () => {
    const { pid } = spawnSync(process.execPath, ['--version']);
    fs.writeFileSync(path.join(dir, 'lock'), String(pid));
    expect(await withRunLock({ runDir: dir }, 'chosen', async () => 3)).toBe(3);
    // A new container can reuse the number.
    fs.writeFileSync(path.join(dir, 'lock'), String(process.pid));
    expect(await withRunLock({ runDir: dir }, 'chosen', async () => 4)).toBe(4);
  });
});

describe('fetchNew', () => {
  it('refuses a whole archive, whose papers it would not find', async () => {
    await expect(fetchNew('unused', ['math', 'stat.ME'])).rejects.toThrow(': math.');
    await expect(fetchNew('unused', undefined)).rejects.toThrow('Choose your arXiv categories');
  });
});
