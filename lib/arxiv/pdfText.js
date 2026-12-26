// The text layer of a PDF, for a file too large to send to a model whole.

import { openPdf } from './openPdf.js';

/**
 * @param {Uint8Array | Buffer} pdfBytes
 * @returns {Promise<string>} '' for a scan without a text layer
 */
export async function pdfText(pdfBytes) {
  const doc = await openPdf(pdfBytes);
  try {
    const pages = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const { items } = await (await doc.getPage(p)).getTextContent();
      pages.push(items.map((it) => `${it.str ?? ''}${it.hasEOL ? '\n' : ''}`).join(''));
    }
    return pages.join('\n\n').trim();
  } finally {
    await doc.loadingTask.destroy();
  }
}
