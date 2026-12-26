// Paper text inside a prompt. Titles, abstracts, and reports are other
// people's words, so none of them may look like the start or end of an entry.

const PAPER_TAG = /<(?=\s*\/?\s*paper)/gi;

export const escapePaperTags = (text) => String(text ?? '').replace(PAPER_TAG, '&lt;');

/** One `<paper>` element. `attribute` is `index="2"` or `id="2612.00001"`. */
export function wrapPaper(attribute, body) {
  return `<paper ${attribute}>\n${escapePaperTags(body)}\n</paper>`;
}

/** A numbered batch: the model answers with each element's `index`. */
export function formatPaperBatch(papers, renderBody) {
  return papers.map((p, i) => wrapPaper(`index="${i + 1}"`, renderBody(p))).join('\n\n');
}
