// The text layer of a PDF, for a file too large to send to a model whole, or a
// model that reads no pictures.

import { openPdf } from './openPdf.js';

// Less than a page of text is a scan, whose text layer holds arXiv's stamp alone.
export const MIN_PDF_TEXT_CHARS = 1_000;

// pdf.js marks line ends; without them the last word of one line runs into
// the first word of the next.
export async function pageText(page) {
  const { items } = await page.getTextContent();
  return items.map((it) => `${it.str ?? ''}${it.hasEOL ? '\n' : ''}`).join('');
}

/**
 * @param {Uint8Array | Buffer} pdfBytes
 * @returns {Promise<string>} '' for a scan without a text layer
 */
export async function pdfText(pdfBytes) {
  const doc = await openPdf(pdfBytes);
  try {
    const pages = [];
    for (let p = 1; p <= doc.numPages; p++) {
      pages.push(await pageText(await doc.getPage(p)));
    }
    return pages.join('\n\n').trim();
  } finally {
    await doc.loadingTask.destroy();
  }
}
