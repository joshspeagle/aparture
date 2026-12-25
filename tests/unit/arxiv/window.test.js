import { describe, it, expect } from 'vitest';
import { buildHarvestWindow, shiftIsoDate } from '../../../lib/arxiv/window.js';

const now = new Date('2026-10-17T06:00:00Z');

describe('buildHarvestWindow', () => {
  const windowFor = (daysBack, coveredThrough) => {
    const { from, until, since, targetDaysBack } = buildHarvestWindow(
      { selectedCategories: ['stat.ML'], daysBack },
      { now, coveredThrough }
    );
    return { from, until, since, targetDaysBack };
  };

  it('reaches a week past the wanted announcements on a first run', () => {
    expect(windowFor(3)).toEqual({
      from: '2026-10-08',
      until: null,
      since: null,
      targetDaysBack: 3,
    });
  });

  it('continues from the last covered announcement, inclusive', () => {
    expect(windowFor(1, '2026-10-14')).toMatchObject({ from: '2026-10-14', since: '2026-10-14' });
  });

  it('keeps the longer reach of a larger daysBack', () => {
    expect(windowFor(5, '2026-10-16')).toMatchObject({ from: '2026-10-05', since: '2026-10-16' });
  });

  it('catches up on 30 days at most', () => {
    expect(windowFor(1, '2026-07-01')).toMatchObject({ from: '2026-09-17', since: '2026-09-17' });
  });

  it('applies config defaults and drops blank categories', () => {
    const w = buildHarvestWindow({ selectedCategories: ['cs.LG', ' '] }, { now });
    expect(w.selectedSubcategories).toEqual(['cs.LG']);
    expect(w).toMatchObject({
      fillupSchedule: [3, 7, 14],
      minPapersPerSubcategory: 5,
      mode: 'auto',
      cacheTtlMinutes: 60,
      windowSemantics: 'submitted-only',
    });
  });
});

describe('shiftIsoDate', () => {
  it('shifts ISO dates forward and backward across month boundaries in UTC', () => {
    expect(shiftIsoDate('2026-10-02', -5)).toBe('2026-09-27');
    expect(shiftIsoDate('2026-09-27', 5)).toBe('2026-10-02');
    expect(shiftIsoDate('2026-10-16', 0)).toBe('2026-10-16');
  });
});
