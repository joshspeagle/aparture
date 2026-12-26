// Opens a PDF with pdf.js, which loads when it is first needed. Server-side only.

import path from 'node:path';

// Files pdf.js needs to decode scanned (fax and JPEG 2000) images and
// non-embedded or Asian fonts. Without them it draws a blank page and raises
// no error. The trailing slashes are required.
const pdfjsDir = path.join(process.cwd(), 'node_modules', 'pdfjs-dist');
const PDFJS_FILES = {
  wasmUrl: `${pdfjsDir}/wasm/`,
  cMapUrl: `${pdfjsDir}/cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${pdfjsDir}/standard_fonts/`,
};

/**
 * @param {Uint8Array | Buffer} pdfBytes
 * @returns {Promise<import('pdfjs-dist').PDFDocumentProxy>} The caller ends it
 *   with `doc.loadingTask.destroy()`.
 */
export async function openPdf(pdfBytes) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loading = getDocument({
    // A copy, because pdf.js takes ownership of the buffer it is given.
    data: new Uint8Array(pdfBytes),
    verbosity: 0,
    isEvalSupported: false,
    ...PDFJS_FILES,
  });
  try {
    return await loading.promise;
  } catch (err) {
    await loading.destroy();
    throw err;
  }
}
