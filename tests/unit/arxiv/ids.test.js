import { describe, it, expect } from 'vitest';
import { findCitedIds, findUnknownIds, normalizeArxivId } from '../../../lib/arxiv/ids.js';

describe('normalizeArxivId', () => {
  it.each([
    ['2612.00001', '2612.00001'],
    ['2612.00001v2', '2612.00001'],
    ['arXiv:2612.00001v1', '2612.00001'],
    ['https://arxiv.org/pdf/2612.00001v3.pdf', '2612.00001'],
    ['hep-th/9901001v1', 'hep-th/9901001'],
    ['math.GT/0309136', 'math/0309136'],
    ['not an id', 'not an id'],
  ])('%s -> %s', (raw, id) => {
    expect(normalizeArxivId(raw)).toBe(id);
  });
});

describe('findCitedIds', () => {
  const ids = (text) => findCitedIds(text).map((c) => c.id);

  it.each([
    [
      'See 2611.09999, 2611.09998v2 and arXiv:2611.09997.',
      ['2611.09999', '2611.09998', '2611.09997'],
    ],
    ['See arXiv:2611.0999 and arXiv:2611.099991.', ['2611.0999', '2611.099991']],
    ['See astro-ph/0601001 and math.GT/0309136v2.', ['astro-ph/0601001', 'math/0309136']],
    ['Adam [1412.6980] and VAEs (1312.6114) differ.', ['1412.6980', '1312.6114']],
    ['See arXiv 1412.6980 or https://arxiv.org/abs/1312.6114v3.', ['1412.6980', '1312.6114']],
    ['Published as doi:10.1093/mnras/stz9999.', ['10.1093/mnras/stz9999']],
    ['(10.1016/0370-2693(95)00001-X)', ['10.1016/0370-2693(95)00001-x']],
    ['See https://doi.org/10.48550/arXiv.2611.09999.', ['2611.09999']],
    ['It is 10.1093/mnras/stz9999’s sequel.', ['10.1093/mnras/stz9999']],
    ['It extends 10.1093/mnras/stz9999—the first map.', ['10.1093/mnras/stz9999']],
    ['Look at 2612.00009, near 2612.00010.', ['2612.00009', '2612.00010']],
  ])('finds the citations in "%s"', (text, expected) => {
    expect(ids(text)).toEqual(expected);
  });

  it.each([
    'The line sits at 1302.1685 Å, or $1302.1685\\,\\AA$.',
    'The λλ1548.2040, 1550.7810 doublet at z = 9.3335.',
    'A period of 1508.12345 days.',
    'It ran for 1508.1234 hours at 1302.1685 angstroms.',
    'The 21 cm line sits at 1420.4058 MHz; 1,302.1685 and 13022.16851 are numbers.',
    'From 2015 to 2024, 94.31% of 2,612 spectra (z = 6–9) passed at 10.1 per cent cost.',
  ])('leaves the measurements in "%s" alone', (text) => {
    expect(ids(text)).toEqual([]);
  });

  it('gives spans that cover the prefix, URL and version', () => {
    const text = 'As https://arxiv.org/abs/2611.09999v2 and doi:10.1093/mnras/stz9999 show.';
    expect(findCitedIds(text).map((c) => text.slice(c.start, c.end))).toEqual([
      'https://arxiv.org/abs/2611.09999v2',
      'doi:10.1093/mnras/stz9999',
    ]);
  });
});

describe('findUnknownIds', () => {
  const unknown = (text, source) => findUnknownIds(text, new Set(), source).map((c) => c.id);

  it.each([
    'Uses the O I 1302.1685 and Si IV 1402.7697 lines.',
    'The O I line (1302.1685) is blended with [Fe II] (1608.45085).',
    'Fe II 1608.45085, 1611.20034, and 2344.21300 Å are resolved.',
    'A transit at BTJD 1712.54321.',
    'The log-evidence is $2311.12345 \\pm 0.2$.',
    'The loss falls to 1901.23456 and extends arXiv:2310.06825.',
  ])('accepts "%s" when the paper says so, and flags it otherwise', (text) => {
    expect(unknown(text, `Abstract. ${text}`)).toEqual([]);
    expect(unknown(text, 'Abstract.')).not.toEqual([]);
  });

  it.each([
    ['2310.06825', 'https://doi.org/10.48550/arXiv.2310.06825v2'],
    ['math/0309136', 'see math.GT/0309136'],
  ])('finds %s in "%s"', (id, source) => {
    expect(unknown(`Extends ${id}.`, source)).toEqual([]);
  });

  it.each([
    ['arXiv:2310.0682', '2310.06825'],
    ['arXiv:2310.06825', '12310.06825 and 1.2310.06825'],
    ['10.5281/zenodo.123', '10.5281/zenodo.1234567'],
  ])('does not take %s for part of "%s"', (cited, source) => {
    expect(unknown(`Extends ${cited}.`, source)).toHaveLength(1);
  });
});
