import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { loadImage, createCanvas } from '@napi-rs/canvas';
import { pdfToPages, pdfToParts } from '../../../lib/llm/pdfPages.js';

const readPdf = (name) =>
  fs.readFileSync(path.resolve(__dirname, '../../fixtures/pdf', name)).toString('base64');
// One page: a paragraph, a line chart, its caption, more text.
const PDF = readPdf('figure.pdf');

async function pixelsOf(image) {
  const picture = await loadImage(Buffer.from(image.split(',')[1], 'base64'));
  const { width, height } = picture;
  const ctx = createCanvas(width, height).getContext('2d');
  ctx.drawImage(picture, 0, 0);
  const { data } = ctx.getImageData(0, 0, width, height);
  let light = 0;
  let dark = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] > 240) light++;
    if (data[i] < 100) dark++;
  }
  return { width, height, dark, lightShare: light / (width * height) };
}

// A blank page of the given size in points.
function blankPdf(width, height) {
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${width} ${height}]>>`,
  ];
  const body = objects.map((o, i) => `${i + 1} 0 obj${o}endobj\n`).join('');
  return Buffer.from(`%PDF-1.4\n${body}trailer<</Root 1 0 R>>\n%%EOF`).toString('base64');
}

describe('pdfToPages', () => {
  it('returns the page text with its line breaks', async () => {
    const [page, ...rest] = await pdfToPages(PDF);
    expect(rest).toEqual([]);
    expect(page.page).toBe(1);
    expect(page.text).toContain('Figure 1. Recovered population versus the injected one');
    expect(page.text).toContain('\n');
  });

  it('returns a readable picture of the page on a white background', async () => {
    const [{ image }] = await pdfToPages(PDF);
    expect(image).toMatch(/^data:image\/jpeg;base64,/);
    const { dark, lightShare } = await pixelsOf(image);
    expect(lightShare).toBeGreaterThan(0.8);
    expect(dark).toBeGreaterThan(1000);
  });

  it('decodes a fax-coded scan, which has no text layer', async () => {
    const [{ text, image }] = await pdfToPages(readPdf('scan.pdf'));
    expect(text).toBe('');
    expect((await pixelsOf(image)).dark).toBeGreaterThan(1000);
  });

  it('shrinks a poster-sized page', async () => {
    const [{ image }] = await pdfToPages(blankPdf(8000, 4000));
    expect(await pixelsOf(image)).toMatchObject({ width: 2000, height: 1000 });
  });

  it('keeps the text of pages past the image limit', async () => {
    const [page] = await pdfToPages(PDF, { maxImages: 0 });
    expect(page.image).toBeNull();
    expect(page.text).toContain('Figure 1.');
  });
});

describe('pdfToParts', () => {
  it('puts each page text before its picture', async () => {
    const parts = await pdfToParts(PDF, { provider: 'xai' });
    expect(parts[0].text).toContain('(1 pages)');
    expect(parts[1].text).toMatch(/^\[Page 1: text, then an image of the page\]\n\S/);
    expect(parts[2].image).toMatch(/^data:image\/jpeg;base64,/);
  });

  it('says when a page comes without a picture', async () => {
    const parts = await pdfToParts(PDF, { provider: 'own-server', maxImages: 0 });
    expect(parts).toHaveLength(2);
    expect(parts[1].text).toMatch(/^\[Page 1: text only\]/);
  });

  it('refuses a scan for a model that gets no pictures', async () => {
    const scan = pdfToParts(readPdf('scan.pdf'), { provider: 'own-server', maxImages: 0 });
    await expect(scan).rejects.toMatchObject({ status: 422, message: /too little readable text/ });
    expect(await pdfToParts(readPdf('scan.pdf'), { provider: 'xai' })).toHaveLength(3);
  });

  it('names the provider when the file cannot be read', async () => {
    const broken = Buffer.from('%PDF-1.4 broken').toString('base64');
    const err = await pdfToParts(broken, { provider: 'openrouter' }).catch((e) => e);
    expect(err).toMatchObject({ provider: 'openrouter', status: 422 });
  });
});
