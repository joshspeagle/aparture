import { describe, it, expect } from 'vitest';
import { groupByPrefix } from '../../../lib/arxiv/sets.js';
import { buildHarvestWindow } from '../../../lib/arxiv/window.js';
import { ARXIV_CATEGORIES } from '../../../utils/arxivCategories.js';

describe('groupByPrefix', () => {
  it('groups subcategories under their prefix preserving insertion order', () => {
    const result = groupByPrefix(['cs.AI', 'stat.ML', 'cs.LG', 'astro-ph.HE']);
    expect(result).toEqual({
      cs: ['cs.AI', 'cs.LG'],
      stat: ['stat.ML'],
      physics: ['astro-ph.HE'],
    });
  });

  it.each([
    ['cs.AI', 'cs'],
    ['stat.ML', 'stat'],
    ['astro-ph.HE', 'physics'],
    ['cond-mat.dis-nn', 'physics'],
    ['hep-th', 'physics'],
    ['econ.GN', 'econ'],
    ['q-bio.NC', 'q-bio'],
  ])('puts %s in the set %s', (category, set) => {
    expect(groupByPrefix([category])).toEqual({ [set]: [category] });
  });

  it('throws ArxivUnknownCategoryError for unknown subcategory', () => {
    expect(() => groupByPrefix(['cs.AI', 'foo.BAR'])).toThrowError(/foo\.BAR/);
  });
});

describe('the category catalogue', () => {
  // A paper lists its leaf categories, so a bare archive code matches nothing.
  it('offers leaf categories alone', () => {
    const codes = Object.values(ARXIV_CATEGORIES).flatMap(({ subcategories }) =>
      Object.values(subcategories).map(({ code }) => code)
    );
    expect(codes).toEqual(expect.arrayContaining(['econ.EM', 'econ.GN', 'econ.TH']));
    const sets = groupByPrefix(codes); // It throws when a code has no set.
    expect(codes.filter((code) => Object.hasOwn(sets, code))).toEqual([]);
  });

  it('reads a saved "econ" as its three categories', () => {
    const { selectedSubcategories } = buildHarvestWindow({
      categories: ['econ', 'stat.ML', 'econ.GN'],
    });
    expect(selectedSubcategories).toEqual(['econ.EM', 'econ.GN', 'econ.TH', 'stat.ML']);
  });
});
