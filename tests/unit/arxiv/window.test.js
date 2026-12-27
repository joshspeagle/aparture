import { describe, it, expect } from 'vitest';
import { buildHarvestWindow, shiftIsoDate } from '../../../lib/arxiv/window.js';

const now = new Date('2026-10-17T06:00:00Z');

describe('buildHarvestWindow', () => {
  const windowFor = (options) => {
    const { from, until, since, today } = buildHarvestWindow({
      categories: ['stat.ML'],
      now,
      ...options,
    });
    return { from, until, since, today };
  };

  it('reaches a week back on a first run', () => {
    expect(windowFor()).toEqual({
      from: '2026-10-10',
      until: null,
      since: null,
      today: '2026-10-17',
    });
  });

  it('continues from the last covered announcement, inclusive', () => {
    expect(windowFor({ coveredThrough: '2026-10-14' })).toMatchObject({
      from: '2026-10-14',
      since: '2026-10-14',
    });
  });

  it('forgets the covered date when only the newest announcement is wanted', () => {
    const wanted = windowFor({ coveredThrough: '2026-09-28', latestOnly: true });
    expect(wanted).toEqual(windowFor());
  });

  it('catches up on 30 days at most', () => {
    expect(windowFor({ coveredThrough: '2026-07-01' })).toMatchObject({
      from: '2026-09-17',
      since: '2026-09-17',
    });
  });

  it('drops blank categories', () => {
    const { selectedSubcategories } = buildHarvestWindow({ categories: ['cs.LG', ' '], now });
    expect(selectedSubcategories).toEqual(['cs.LG']);
  });
});

describe('shiftIsoDate', () => {
  it('shifts ISO dates forward and backward across month boundaries in UTC', () => {
    expect(shiftIsoDate('2026-10-02', -5)).toBe('2026-09-27');
    expect(shiftIsoDate('2026-09-27', 5)).toBe('2026-10-02');
    expect(shiftIsoDate('2026-10-16', 0)).toBe('2026-10-16');
  });
});
