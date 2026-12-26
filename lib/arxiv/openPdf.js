// Opens a PDF with pdf.js, which loads when it is first needed. Server-side only.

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
  });
  try {
    return await loading.promise;
  } catch (err) {
    await loading.destroy();
    throw err;
  }
}
