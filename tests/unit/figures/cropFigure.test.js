import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { cropFigure, figureNumber, listFigures } from '../../../lib/figures/cropFigure.js';
import { makeFigurePage } from '../../fixtures/pdf/makePdf.js';

// One page: a paragraph, a line chart, its caption, more text, and a body
// sentence that mentions "Figure 1" mid-paragraph.
const PDF = fs.readFileSync(path.resolve(__dirname, '../../fixtures/pdf/figure.pdf'));

describe('figureNumber', () => {
  it.each([
    ['Figure 3', '3'],
    ['Fig. 2', '2'],
    ['FIG. 12', '12'],
    ['Figure S2', 'S2'],
    ['Figure A.1', 'A.1'],
    ['Figure 3.2', '3.2'],
    ['Figure 3a.', '3'],
    ['Table 1', null],
    ['', null],
    [null, null],
  ])('%s → %s', (label, expected) => {
    expect(figureNumber(label)).toBe(expected);
  });
});

describe('cropFigure', () => {
  it('crops the figure above its caption and returns the caption verbatim', async () => {
    const crop = await cropFigure(PDF, 'Figure 1');
    expect(crop).not.toBeNull();
    expect(crop.page).toBe(1);
    expect(crop.caption).toBe(
      'Figure 1. Recovered population versus the injected one, for every bin of the survey.'
    );
    expect(crop.png.subarray(1, 4).toString('ascii')).toBe('PNG');
    // The chart is 420x220 CSS px at 2x; the crop holds it and stops at the
    // paragraph above, whose last line is short.
    expect(crop.width).toBeGreaterThan(500);
    expect(crop.width).toBeLessThan(1000);
    expect(crop.height).toBeGreaterThan(250);
    expect(crop.height).toBeLessThan(500);
  });

  it('accepts the abbreviated label', async () => {
    expect((await cropFigure(PDF, 'Fig. 1'))?.page).toBe(1);
  });

  it('returns null for a figure the paper does not have', async () => {
    expect(await cropFigure(PDF, 'Figure 2')).toBeNull();
  });

  it('returns null for a label that names no figure, or no bytes', async () => {
    expect(await cropFigure(PDF, 'Table 1')).toBeNull();
    expect(await cropFigure(new Uint8Array(0), 'Figure 1')).toBeNull();
  });

  it.each([
    ['Fig. 3', ['Fig. 3 Recovered population'], 'Fig. 3 Recovered population'],
    ['Figure 3', ['Figure 3 (left) Recovered population'], 'Figure 3 (left) Recovered population'],
    ['Fig. 3', ['Fig. 3 (Color online) SFR map'], 'Fig. 3 (Color online) SFR map'],
    ['Figure 3.2', ['Figure 3.1: First', 'Figure 3.2: Second'], 'Figure 3.2: Second'],
    ['Figure 3', ['Figure 3.1: First'], null],
    ['Figure A.1', ['Figure A.1. Posterior'], 'Figure A.1. Posterior'],
    [
      'Extended Data Fig. 2',
      ['Fig. 2. Main', 'Extended Data Fig. 2. Robustness'],
      'Extended Data Fig. 2. Robustness',
    ],
    ['Extended Data Fig. 2', ['Fig. 2. Main'], null],
    ['Fig. 2', ['Extended Data Fig. 2. Robustness'], null],
    ['Figure 3', ['Fig. 3 In contrast, a body line', 'Figure 3. Caption'], 'Figure 3. Caption'],
    ['Figure 3', ['Figure 3 shows the recovered population'], null],
    ['Fig. 3', ['Fig. 3 ALMA data confirm the trend at every redshift'], null],
    ['Fig. 3', ['Fig. 3 (right) We find the same trend'], null],
  ])('finds the caption of %s among %j', async (label, captions, expected) => {
    expect((await cropFigure(makeFigurePage(...captions), label))?.caption ?? null).toBe(expected);
  });

  it('leaves the caller’s bytes usable', async () => {
    const bytes = new Uint8Array(PDF);
    await cropFigure(bytes, 'Figure 1');
    expect(bytes.byteLength).toBe(PDF.byteLength);
  });
});

describe('listFigures', () => {
  it('lists dotted numbers and titles without punctuation, once each', async () => {
    const figures = await listFigures(
      makeFigurePage('Fig. 3.1 First result', 'Fig. 3.2 Second result', 'Fig. 3.1 Again')
    );
    expect(figures.map(({ id, label }) => [id, label])).toEqual([
      ['Figure 3.1', 'Fig. 3.1'],
      ['Figure 3.2', 'Fig. 3.2'],
    ]);
  });
});
