// Runs the real window and harvest code day by day against a
// simulated arXiv that follows its published announcement schedule, and
// checks that a reader is shown every announced paper exactly once.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { harvest } from '../../../lib/arxiv/ingest.js';
import { buildHarvestWindow } from '../../../lib/arxiv/window.js';
import { coverageOf, coveredDate } from '../../../lib/arxiv/coverage.js';

const HOUR = 3600e3;
const DAY = 24 * HOUR;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const weekday = (ms) => new Date(ms).getUTCDay();
const isWeekend = (ms) => [0, 6].includes(weekday(ms));

// Standard Time throughout: cutoff 14:00 ET is 19:00 UTC, and a batch is
// announced at 20:00 ET, 01:00 UTC on the next day.
function simulateArxiv({ start, end, perHour = 2, noAnnouncement = [], category = 'cs.LG' }) {
  const papers = [];
  for (let t = Date.parse(start); t < Date.parse(end); t += HOUR / perHour) {
    let cutoff = Date.parse(`${isoDay(t)}T19:00:00Z`);
    if (cutoff <= t) cutoff += DAY;
    while (isWeekend(cutoff)) cutoff += DAY;
    // The evening of the cutoff, except that Friday's batch waits for Sunday.
    let evening = weekday(cutoff) === 5 ? cutoff + 2 * DAY : cutoff;
    while (noAnnouncement.includes(isoDay(evening)) || [5, 6].includes(weekday(evening))) {
      evening += DAY;
    }
    const announcedAt = evening + 6 * HOUR;
    papers.push({
      id: `p${papers.length}`,
      title: '',
      abstract: '',
      published: isoDay(t),
      submitted: new Date(t).toISOString(),
      announcedAt,
      announced: isoDay(announcedAt),
      revised: false,
      categories: [category],
      fetchedCategory: category,
    });
  }
  return papers;
}

// Mulberry32, so that every run of the test sees the same histories.
function seeded(state) {
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const ATOM_CAP = 300;

// What earlier runs leave behind: the papers they screened, and the date they reached.
const emptyMemory = () => ({ seen: {}, covered: null });

// `source` is 'atom' for a reader whose OAI requests all fail.
function createReader({ papers, source = 'oai', memory = emptyMemory() }) {
  const { seen } = memory;
  const requests = [];

  async function run(at, { latestOnly } = {}) {
    const now = new Date(at);
    const available = papers.filter((p) => p.announcedAt <= now.getTime());
    const window = buildHarvestWindow({
      categories: ['cs.LG'],
      now,
      coveredThrough: memory.covered,
      latestOnly,
    });
    const result = await harvest(window, {
      password: 'pw',
      abortSignal: { aborted: false },
      sleepImpl: async () => {},
      harvestOaiImpl: async ({ from, until }) => {
        if (source === 'atom') throw new Error('OAI is down');
        requests.push({ from, until });
        return available
          .map((p) => ({ ...p, announced: p.editedAt <= now ? isoDay(p.editedAt) : p.announced }))
          .filter((p) => p.announced >= from && (!until || p.announced <= until));
      },
      fetchAtomImpl: async ({ from, until, onTruncated }) => {
        requests.push({ from, until });
        // The end minute is read as its first second, the stricter meaning.
        const stamp = (date, time) => (date.length === 10 ? `${date}T${time}` : date);
        const [first, last] = [stamp(from, '00:00'), stamp(until, '23:59')];
        const matches = available.filter(
          (p) => p.submitted >= first && p.submitted <= `${last}:00.000Z`
        );
        if (matches.length > ATOM_CAP) onTruncated?.();
        return matches
          .slice(0, ATOM_CAP)
          .map(({ announced: _, submitted, ...p }) => ({ ...p, published: submitted }));
      },
    });
    const kept = result.papers.filter((p) => !seen[p.id]);
    for (const p of kept) seen[p.id] = isoDay(now.getTime());
    memory.covered = coverageOf(kept, result.coverage)?.through ?? memory.covered;
    return { ...result, kept, window };
  }

  return { run, seen, requests };
}

async function runWeekdays(reader, from, to, { skip = () => false } = {}) {
  const kept = {};
  for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) {
    if (isWeekend(t) || skip(isoDay(t))) continue;
    kept[isoDay(t)] = (await reader.run(t)).kept.length;
  }
  return kept;
}

const neverShown = (papers, seen, { after, before }) =>
  papers.filter((p) => p.announced > after && p.announced <= before && !seen[p.id]);

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('announcement coverage', () => {
  // Five weeks with a skipped week and no announcement on a Monday holiday.
  const papers = simulateArxiv({
    start: '2026-11-02T00:00:00Z',
    end: '2026-12-12T00:00:00Z',
    noAnnouncement: ['2026-12-07'],
  });
  const skip = (day) => day >= '2026-11-23' && day <= '2026-11-27';
  const inScope = { after: '2026-11-09', before: '2026-12-11' };

  for (const [when, hour] of [
    ['morning', 'T12:00:00Z'],
    ['night', 'T06:00:00Z'],
  ]) {
    it(`shows every announced paper to a weekday ${when} reader`, async () => {
      const reader = createReader({ papers });
      const kept = await runWeekdays(reader, `2026-11-09${hour}`, `2026-12-11${hour}`, { skip });

      expect(neverShown(papers, reader.seen, inScope)).toEqual([]);
      // Friday to Friday around the skipped week: six announcements at once.
      expect(kept['2026-11-30']).toBeGreaterThan(5 * kept['2026-12-02']);
    });
  }

  it('shows the batch announced the evening before a morning run', async () => {
    const reader = createReader({ papers });
    const { kept } = await reader.run('2026-11-09T12:00:00Z');
    expect(new Set(kept.map((p) => p.announced))).toEqual(new Set(['2026-11-09']));
    expect(new Set(kept.map((p) => p.published))).toEqual(new Set(['2026-11-05', '2026-11-06']));
  });

  it('leaves the end date out of the OAI request, as arXiv advises', async () => {
    const reader = createReader({ papers });
    await reader.run('2026-11-10T12:00:00Z');
    await reader.run('2026-11-12T12:00:00Z');
    expect(reader.requests).toEqual([
      { from: '2026-11-03', until: null },
      { from: '2026-11-10', until: null },
    ]);
  });

  for (const source of ['oai', 'atom']) {
    it(`leaves an announcement that still arrives for the next run (${source})`, async () => {
      // On Monday evening, 100 papers of the batch are there at 01:10 UTC, and the rest later.
      const batch = papers.filter((p) => p.announced === '2026-11-10');
      const slow = papers.map((p) =>
        batch.indexOf(p) < 100 ? p : { ...p, announcedAt: p.announcedAt + 2 * HOUR }
      );
      const reader = createReader({ papers: slow, source });
      await reader.run('2026-11-09T12:00:00Z');

      const evening = await reader.run('2026-11-10T01:10:00Z');
      expect(evening.kept).toEqual([]);
      expect(evening.waiting).toBe('2026-11-10');

      const morning = await reader.run('2026-11-10T12:00:00Z');
      expect(morning.kept.map((p) => p.id).sort()).toEqual(batch.map((p) => p.id).sort());
    });
  }

  it('completes a date that an earlier run covered too soon', async () => {
    const memory = { seen: {}, covered: '2026-11-10' };
    const reader = createReader({ papers, memory });
    const { kept, waiting } = await reader.run('2026-11-10T01:10:00Z');
    expect(waiting).toBeNull();
    expect(kept.length).toBeGreaterThan(0);
  });

  it('keeps an earlier paper that was revised while the new announcement arrives', async () => {
    const paper = papers.find((p) => p.announced === '2026-11-20');
    const editedAt = Date.parse('2026-12-04T01:30:00Z');
    const edited = papers.map((p) => (p === paper ? { ...p, editedAt, revised: true } : p));
    const memory = { seen: {}, covered: '2026-11-19' };
    const reader = createReader({ papers: edited, memory });
    const { kept, coverage } = await reader.run('2026-12-04T02:00:00Z');
    expect(kept.map((p) => p.id)).toContain(paper.id);
    expect(coverage.through).toBe('2026-12-03');
  });

  it('takes nothing from an announcement that begins during the harvest', async () => {
    // In summer, the first records come at 00:00 UTC.
    const early = papers.map((p) => ({ ...p, announcedAt: p.announcedAt - HOUR - 60e3 }));
    const reader = createReader({ papers: early });
    await reader.run('2026-11-09T12:00:00Z');
    const { kept, waiting } = await reader.run('2026-11-09T23:59:30Z');
    expect([kept, waiting]).toEqual([[], '2026-11-10']);
  });

  for (const source of ['oai', 'atom']) {
    it(`shows every paper once to an evening reader (${source})`, async () => {
      const reader = createReader({ papers, source });
      await runWeekdays(reader, '2026-11-09T01:30:00Z', '2026-12-11T01:30:00Z', { skip });
      expect(
        neverShown(papers, reader.seen, { after: '2026-11-06', before: '2026-12-10' })
      ).toEqual([]);
    });
  }

  it('can fetch the newest announcement alone after a gap', async () => {
    const reader = createReader({ papers });
    await reader.run('2026-11-20T12:00:00Z');
    const { kept, coverage } = await reader.run('2026-11-30T12:00:00Z', {
      latestOnly: true,
    });
    expect(new Set(kept.map((p) => p.announced))).toEqual(new Set(['2026-11-30']));
    expect(coverage).toEqual({ from: '2026-11-30', through: '2026-11-30' });
  });

  it('returns no new papers on a second run the same day', async () => {
    const reader = createReader({ papers });
    await reader.run('2026-11-20T12:00:00Z');
    const second = await reader.run('2026-11-20T15:00:00Z');
    expect(second.kept).toEqual([]);
    expect(second.papers.length).toBeGreaterThan(0);
  });

  it('picks up records published after a run that landed mid-update', async () => {
    const batch = papers.filter((p) => p.announced === '2026-11-19');
    const late = new Set(batch.slice(0, -10).map((p) => p.id));
    const staggered = papers.map((p) =>
      late.has(p.id) ? { ...p, announcedAt: p.announcedAt + 6 * HOUR } : p
    );
    const reader = createReader({ papers: staggered });
    const first = await reader.run('2026-11-19T06:00:00Z');
    expect(first.kept).toHaveLength(10);
    const second = await reader.run('2026-11-20T12:00:00Z');
    expect(second.kept.filter((p) => late.has(p.id))).toHaveLength(late.size);
  });

  it('catches up on the Atom path too, splitting ranges that hit its cap', async () => {
    const reader = createReader({ papers, source: 'atom' });
    await runWeekdays(reader, '2026-11-09T12:00:00Z', '2026-12-11T12:00:00Z', { skip });
    expect(neverShown(papers, reader.seen, inScope)).toEqual([]);
  });

  it('splits a single day on the Atom path when it holds more than one page', async () => {
    const busy = simulateArxiv({
      start: '2026-11-02T00:00:07Z',
      end: '2026-11-21T00:00:00Z',
      perHour: 23,
    });
    const reader = createReader({ papers: busy, source: 'atom' });
    await runWeekdays(reader, '2026-11-09T12:00:00Z', '2026-11-20T12:00:00Z');
    expect(neverShown(busy, reader.seen, { after: '2026-11-06', before: '2026-11-20' })).toEqual(
      []
    );
  });

  it('stops at the earlier date when Atom runs ahead of a delayed batch', async () => {
    // Atom's estimate for these is Dec 8, and OAI has reached Dec 4.
    expect(
      coveredDate(
        [
          { announced: '2026-12-04', published: '2026-12-03' },
          { published: '2026-12-06T12:00:00Z' },
        ],
        { since: null }
      )
    ).toBe('2026-12-04');
    expect(coveredDate([], { since: '2026-12-04' })).toBe('2026-12-04');
  });

  it('continues without a loss when OAI and Atom alternate', async () => {
    const memory = emptyMemory();
    const oai = createReader({ papers, memory });
    const atom = createReader({ papers, memory, source: 'atom' });
    let turn = 0;
    const alternating = { run: (t) => (turn++ % 2 ? atom : oai).run(t) };
    await runWeekdays(alternating, '2026-11-09T12:00:00Z', '2026-12-11T12:00:00Z', { skip });
    expect(neverShown(papers, memory.seen, inScope)).toEqual([]);
  });

  // OAI gives an edited record the day of its edit, on days without an
  // announcement too. Each history has a holiday with one edit a day, and a
  // reader who skips days and switches between the two sources.
  it('loses nothing when the source changes around a long holiday', async () => {
    const lost = [];
    for (let seed = 1; seed <= 60; seed++) {
      const random = seeded(seed);
      const days = (from, count) =>
        Array.from({ length: count }, (_, i) => Date.parse(from) + i * DAY);
      const holiday = days(`2026-12-0${1 + Math.floor(random() * 4)}`, 5);
      const history = simulateArxiv({
        start: '2026-11-16T00:00:00Z',
        end: '2026-12-12T00:00:00Z',
        perHour: 0.25,
        noAnnouncement: holiday.map(isoDay),
      });
      for (const day of holiday) {
        const known = history.filter((p) => p.announcedAt < day && !p.editedAt);
        known.at(-1 - Math.floor(random() * 9)).editedAt = day + HOUR;
      }
      const memory = emptyMemory();
      const readers = ['oai', 'atom'].map((source) =>
        createReader({ papers: history, memory, source })
      );
      await readers[0].run('2026-11-27T12:00:00Z');
      for (const day of days('2026-11-28', 14)) {
        if (random() < 0.5) await readers[Math.floor(random() * 2)].run(day + 12 * HOUR);
      }
      await readers[1].run('2026-12-12T12:00:00Z');
      const missed = neverShown(history, memory.seen, {
        after: '2026-11-27',
        before: '2026-12-11',
      });
      if (missed.length > 0) lost.push(seed);
    }
    expect(lost).toEqual([]);
  });
});

describe('announcement coverage: records that are not plain new papers', () => {
  const papers = simulateArxiv({ start: '2026-11-02T00:00:00Z', end: '2026-11-21T00:00:00Z' });
  const record = (id, published, announced, extra = {}) => ({
    ...papers[0],
    id,
    published,
    submitted: `${published}T00:00:00.000Z`,
    announced,
    announcedAt: Date.parse(`${announced}T01:00:00Z`),
    ...extra,
  });

  it('shows a paper that moderators held, and drops revisions of older papers', async () => {
    const extra = [
      record('held', '2026-11-03', '2026-11-19'),
      record('old-revised', '2024-05-01', '2026-11-19', { revised: true }),
      record('old-metadata-edit', '2024-05-01', '2026-11-19'),
      record('last-month-revised', '2026-10-20', '2026-11-19', { revised: true }),
    ];
    const reader = createReader({ papers: [...papers, ...extra] });
    await runWeekdays(reader, '2026-11-16T12:00:00Z', '2026-11-20T12:00:00Z');
    expect(extra.filter((p) => reader.seen[p.id]).map((p) => p.id)).toEqual(['held']);
  });

  it('counts a hold of up to 30 days', async () => {
    const extra = [
      record('30-days', '2026-10-20', '2026-11-19'),
      record('31-days', '2026-10-19', '2026-11-19'),
    ];
    const reader = createReader({ papers: [...papers, ...extra] });
    await reader.run('2026-11-19T12:00:00Z');
    expect(extra.filter((p) => reader.seen[p.id]).map((p) => p.id)).toEqual(['30-days']);
  });

  it('shows a paper revised between its announcement and a catch-up run', async () => {
    const revised = record('revised-while-away', '2026-11-12', '2026-11-20', { revised: true });
    const reader = createReader({ papers: [...papers, revised] });
    await reader.run('2026-11-12T12:00:00Z');
    const { kept } = await reader.run('2026-11-20T12:00:00Z');
    expect(kept.map((p) => p.id)).toContain('revised-while-away');
  });

  it('does not take a weekend metadata edit for the newest announcement', async () => {
    const edit = record('weekend-edit', '2026-11-12', '2026-11-14');
    const reader = createReader({ papers: [...papers, edit] });
    const { kept, coverage } = await reader.run('2026-11-14T12:00:00Z');
    expect(new Set(kept.map((p) => p.announced))).toEqual(new Set(['2026-11-13', '2026-11-14']));
    // The next run continues from the announcement, since no batch came with the edit.
    expect(coverage).toEqual({ from: '2026-11-13', through: '2026-11-13' });
  });

  it('does not take a weekend for an announcement when the last submissions were edited', async () => {
    const edits = papers
      .filter((p) => p.announced === '2026-11-13' && p.published === '2026-11-12')
      .map((p) => p.id);
    const edited = papers.map((p) =>
      edits.includes(p.id) ? { ...p, announced: '2026-11-14', announcedAt: p.announcedAt + DAY } : p
    );
    const reader = createReader({ papers: edited });
    const { kept } = await reader.run('2026-11-14T12:00:00Z');
    const friday = edited.filter((p) => p.announced === '2026-11-13').map((p) => p.id);
    expect(friday.length).toBeGreaterThan(5);
    expect(kept.map((p) => p.id)).toEqual(expect.arrayContaining(friday));
  });

  // Both papers were submitted on Tuesday, before and after the cutoff.
  it.each(['oai', 'atom'])(
    'tells two small batches with one submission date apart (%s)',
    async (source) => {
      const two = [
        record('wednesday', '2026-11-10', '2026-11-11', { submitted: '2026-11-10T15:00:00.000Z' }),
        record('thursday', '2026-11-10', '2026-11-12', { submitted: '2026-11-10T20:00:00.000Z' }),
      ];
      const reader = createReader({ papers: two, source });
      const { coverage } = await reader.run('2026-11-12T12:00:00Z');
      expect(coverage.from).toBe('2026-11-12');
    }
  );

  it('counts a delayed batch whose last paper was edited', async () => {
    // Nothing on the 11th and 12th. The delayed batch comes on the 13th.
    const at = (id, submitted, announced) =>
      record(id, submitted.slice(0, 10), announced, { submitted });
    const list = [
      at('before', '2026-11-09T15:00:00.000Z', '2026-11-10'),
      at('delayed', '2026-11-10T15:00:00.000Z', '2026-11-13'),
      at('delayed-last', '2026-11-12T15:00:00.000Z', '2026-11-16'),
    ];
    const reader = createReader({ papers: list });
    const { coverage } = await reader.run('2026-11-16T12:00:00Z');
    expect(coverage.from).toBe('2026-11-13');
  });

  it('does not take a holiday with metadata edits alone for an announcement', async () => {
    // No batch on Thursday the 12th. Two older papers were edited that day.
    const holiday = simulateArxiv({
      start: '2026-11-02T00:00:00Z',
      end: '2026-11-21T00:00:00Z',
      noAnnouncement: ['2026-11-11'],
    });
    const edits = [
      record('edit-1', '2026-11-09', '2026-11-12'),
      record('edit-2', '2026-11-10', '2026-11-12'),
    ];
    const reader = createReader({ papers: [...holiday, ...edits] });
    const { kept } = await reader.run('2026-11-12T12:00:00Z');
    expect(kept.filter((p) => p.announced === '2026-11-11').length).toBeGreaterThan(20);
  });
});
