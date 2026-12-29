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
  await fetchNew('unused', ['stat.ME'], { now, log: (line) => lines.push(line) });
  return { window: harvestHere.mock.calls[0][0], log: lines.join('\n') };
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
