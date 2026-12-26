import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { pdfText } from '../../../lib/arxiv/pdfText.js';

const readPdf = (name) => fs.readFileSync(path.resolve('tests/fixtures/pdf', name));

describe('pdfText', () => {
  it('returns the text with its line breaks', async () => {
    const text = await pdfText(readPdf('figure.pdf'));
    expect(text).toContain('Figure 1. Recovered population versus the injected one');
    expect(text).toContain('\n');
  });

  it('is empty for a scan, which has no text layer', async () => {
    expect(await pdfText(readPdf('scan.pdf'))).toBe('');
  });

  it('fails on a file that cannot be read', async () => {
    await expect(pdfText(Buffer.from('%PDF-1.4 broken'))).rejects.toThrow();
  });
});
