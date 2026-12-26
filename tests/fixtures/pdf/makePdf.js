// A one-page PDF with lines of text and filled boxes at given heights, for
// captions that the fixture files do not cover.

/** @param {Array<{t: string, y: number} | {rect: number[]}>} blocks */
export function makePdf(blocks) {
  const content = blocks
    .map((b) =>
      b.rect
        ? `1 0 0 rg ${b.rect.join(' ')} re f 0 g\n`
        : `BT /F1 10 Tf 72 ${b.y} Td (${b.t.replace(/[()\\]/g, '\\$&')}) Tj ET\n`
    )
    .join('');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(at).padStart(10, '0')} 00000 n \n`;
  });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.join('')}`;
  out += `trailer << /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

const BODY =
  'The survey selection function recovers the population parameters within the stated uncertainty';

/** A page with one box per caption, each between lines of body text. */
export function makeFigurePage(...captions) {
  return makePdf([
    { t: BODY, y: 740 },
    { t: BODY, y: 728 },
    ...captions.flatMap((t, i) => {
      const top = 700 - 230 * i;
      return [
        { rect: [150, top - 140, 200, 130] },
        { t, y: top - 160 },
        { t: BODY, y: top - 190 },
        { t: BODY, y: top - 202 },
      ];
    }),
  ]);
}
