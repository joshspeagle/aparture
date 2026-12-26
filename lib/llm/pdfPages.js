// A PDF as page texts and page pictures, for providers that cannot read a PDF
// themselves. Anthropic, Google and OpenAI do the same conversion on their
// side.
//
// Server-side only: pdf.js renders through @napi-rs/canvas.

import { openPdf } from '../arxiv/openPdf.js';
import { MIN_PDF_TEXT_CHARS, pageText } from '../arxiv/pdfText.js';
import { ProviderError } from './ProviderError.js';

// 1.5 pixels per PDF point (108 dpi) keeps body text, axis labels and
// subscripts legible at about 0.5 MB a page. The side limit is for posters,
// which would otherwise take gigabytes of memory.
const RENDER_SCALE = 1.5;
const MAX_SIDE_PX = 2000;
const JPEG_QUALITY = 80;
// A thesis or a long appendix would make a request of tens of megabytes, so
// pages past this are sent as text only.
const MAX_PAGE_IMAGES = 40;

async function pageImage(page, createCanvas) {
  const { width, height } = page.getViewport({ scale: 1 });
  const scale = Math.min(RENDER_SCALE, MAX_SIDE_PX / Math.max(width, height));
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport }).promise;
  const jpeg = await canvas.encode('jpeg', JPEG_QUALITY);
  return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
}

/**
 * @param {string} pdfBase64
 * @param {Object} [options]
 * @param {number} [options.maxImages=MAX_PAGE_IMAGES]
 * @param {AbortSignal} [options.signal]  checked before each page
 * @returns {Promise<Array<{page: number, text: string, image: string|null}>>}
 *   `image` is a JPEG data URL, or null past `maxImages`
 */
export async function pdfToPages(pdfBase64, { maxImages = MAX_PAGE_IMAGES, signal } = {}) {
  const { createCanvas } = await import('@napi-rs/canvas');
  const doc = await openPdf(Buffer.from(pdfBase64, 'base64'));
  try {
    const pages = [];
    for (let p = 1; p <= doc.numPages; p++) {
      signal?.throwIfAborted();
      const page = await doc.getPage(p);
      pages.push({
        page: p,
        text: (await pageText(page)).trim(),
        image: p <= maxImages ? await pageImage(page, createCanvas) : null,
      });
      page.cleanup();
    }
    return pages;
  } finally {
    await doc.loadingTask.destroy();
  }
}

/**
 * A PDF as the parts of a message, in page order.
 *
 * @param {string} pdfBase64
 * @param {{provider: string, maxImages?: number, signal?: AbortSignal}} options
 * @returns {Promise<Array<{text: string} | {image: string}>>}
 */
export async function pdfToParts(pdfBase64, { provider, maxImages, signal }) {
  let pages;
  try {
    pages = await pdfToPages(pdfBase64, { maxImages, signal });
  } catch (err) {
    signal?.throwIfAborted();
    // 422 is not retried: the same file would fail again.
    throw new ProviderError({
      provider,
      status: 422,
      message: `could not convert this PDF: ${err.message}`,
    });
  }
  const readable = pages.reduce((sum, { text }) => sum + text.length, 0);
  const images = pages.filter(({ image }) => image).length;
  if (images < Math.min(pages.length, MAX_PAGE_IMAGES) && readable < MIN_PDF_TEXT_CHARS) {
    // A scan. A model would answer from the title and invent the rest.
    throw new ProviderError({
      provider,
      status: 422,
      message:
        'this PDF has too little readable text for a model that does not get its page images',
    });
  }
  const parts = [{ text: `The paper's PDF follows, page by page (${pages.length} pages).` }];
  for (const { page, text, image } of pages) {
    const note = image ? 'text, then an image of the page' : 'text only';
    parts.push({ text: `[Page ${page}: ${note}]\n${text}` });
    if (image) parts.push({ image });
  }
  return parts;
}
