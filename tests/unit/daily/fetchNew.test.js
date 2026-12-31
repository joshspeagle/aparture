import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchNew } from '../../../lib/daily/fetchNew.js';
import { harvestHere } from '../../../lib/headless/harvestHere.js';

vi.mock('../../../lib/headless/harvestHere.js', () => ({ harvestHere: vi.fn() }));
vi.mock('../../../lib/memory/papers.js', () => ({
  coveredThrough: async () => '2026-12-24',
  screenedSince: async () => new Set(),
}));

const fetchAt = async (clock, now = new Date(clock)) => {
  vi.setSystemTime(new Date(clock));
  const lines = [];
  const found = await fetchNew('unused', ['stat.ME'], { now, log: (line) => lines.push(line) });
  return { window: harvestHere.mock.calls[0][0], log: lines.join('\n'), found };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  harvestHere.mockReset().mockResolvedValue({
    papers: [],
    truncated: [],
    waiting: '2026-12-29',
    coverage: { from: '2026-12-28', through: '2026-12-28' },
  });
});
afterEach(() => vi.useRealTimers());

describe('the window that fetchNew asks for', () => {
  it('has no end date while an announcement arrives, and names the announcement', async () => {
    // An end date would hide the papers that were revised on that date.
    const { window, log } = await fetchAt('2026-12-29T01:09:00Z');
    expect(window).toMatchObject({ today: '2026-12-28', until: null });
    expect(log).toContain('The papers of 2026-12-29 are left for the next run.');
  });

  it('ends at an earlier time that the reader gives, and names nothing', async () => {
    const { window, log } = await fetchAt('2026-12-29T01:09:00Z', new Date('2026-12-28'));
    expect(window).toMatchObject({ today: '2026-12-28', until: '2026-12-28' });
    expect(log).not.toContain('left for the next run');
  });
});

describe('papers that arXiv added to a covered announcement', () => {
  const paper = (id, announced) => ({
    id,
    announced,
    title: 'T',
    published: `${announced}T00:00:00Z`,
  });
  const fetchPapers = (...papers) => {
    const coverage = { from: '2026-12-24', through: '2026-12-28' };
    harvestHere.mockResolvedValue({ papers, truncated: [], waiting: null, coverage });
    return fetchAt('2026-12-28T12:00:00Z');
  };

  it('are counted with their date, and the covered date moves on', async () => {
    const { found, log } = await fetchPapers(
      paper('2612.00001', '2026-12-24'),
      paper('2612.00002', '2026-12-24'),
      paper('2612.00003', '2026-12-28')
    );
    expect(found.addedLater).toEqual({ date: '2026-12-24', papers: 2 });
    expect(found).toMatchObject({ from: '2026-12-24', through: '2026-12-28' });
    expect(log).toContain('2 papers announced by 2026-12-24 that the last run did not screen.');
  });

  it('are not counted by a date that was only estimated', async () => {
    const { found } = await fetchPapers({
      ...paper('2612.00004'),
      published: '2026-12-22T15:00:00Z',
    });
    expect(found.papers).toHaveLength(1);
    expect(found).not.toHaveProperty('addedLater');
  });

  it('leave no trace when there are none', async () => {
    const { found, log } = await fetchPapers(paper('2612.00003', '2026-12-28'));
    expect(found).not.toHaveProperty('addedLater');
    expect(log).not.toContain('did not screen');
  });
});
