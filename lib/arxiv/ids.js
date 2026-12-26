// arXiv IDs and DOIs as they appear in model output and in prose.

const NEW_ID = String.raw`\d{4}\.\d{4,5}`;
const ARCHIVES =
  'astro-ph|cond-mat|gr-qc|hep-(?:ex|lat|ph|th)|math-ph|nucl-(?:ex|th)|quant-ph|q-bio|q-alg|' +
  'alg-geom|dg-ga|funct-an|chao-dyn|solv-int|patt-sol|adap-org|comp-gas|cmp-lg|physics|nlin|math|stat|cs';
const OLD_ID = String.raw`(?:${ARCHIVES})(?:\.[a-z]{2})?/\d{7}`;
const URL_PREFIX = String.raw`(?:https?://)?(?:www\.|export\.)?arxiv\.org/(?:abs|pdf|html)/`;

/**
 * The bare form of an ID: no URL, "arXiv:" prefix, version, or subject class.
 * Text that is not an arXiv ID comes back trimmed and otherwise unchanged.
 */
export function normalizeArxivId(id) {
  const text = String(id ?? '').trim();
  const match = text.match(
    new RegExp(`^(?:${URL_PREFIX}|arxiv:\\s*)?(${NEW_ID}|${OLD_ID})(?:v\\d+)?(?:\\.pdf)?$`, 'i')
  );
  return match ? match[1].toLowerCase().replace(/\.[a-z]{2}(?=\/)/, '') : text;
}

// ASCII only, so that a following ’s or em dash stays out of the DOI.
const DOI =
  /((?:https?:\/\/(?:dx\.)?doi\.org\/|\bdoi:\s*)?)(\b10\.\d{4,9}\/[^\s"'<>\]}|,;\u0080-\uffff]+)/gi;
const ARXIV_DOI = /^10\.48550\/arxiv\.(.+)$/i;

// With a marker, any ID-shaped text counts, malformed numbers included.
const MARKED_ID = new RegExp(
  `(?:${URL_PREFIX}|\\barxiv(?:\\s+(?:id|preprint))?[.:\\s]\\s*)(\\d{4}\\.\\d{4,6}|${OLD_ID})(?:v\\d+)?(?:\\.pdf)?(?![\\d/])`,
  'gi'
);
const BARE_OLD_ID = new RegExp(`(?<![\\w/.-])(${OLD_ID})(?:v\\d+)?(?!\\d)`, 'gi');
// YYMM.NNNNN from 2015 on, and YYMM.NNNN from April 2007 to December 2014.
const BARE_NEW_ID =
  /(?<![\d.])((?:1[5-9]|[23]\d)(?:0[1-9]|1[0-2])\.\d{5}|(?:0[7-9]|1[0-4])(?:0[1-9]|1[0-2])\.\d{4})(v\d+)?(?!\d|\.\d)/gi;

// A value may differ from the paper's when a unit follows it, through rounding
// or conversion.
const UNIT_AFTER =
  /^[\s\\,~$-]*(?:[\u00c5\u212b]|AA|[ckmnµμ]?m|[kMGT]?(?:Hz|eV|pc)|m?s|[kMG]?yr|mag|K|%|angstroms?|seconds?|minutes?|hours?|days?|years?)(?![\p{L}\d])/u;

const trimDoi = (raw) => {
  let doi = raw.replace(/[.:!?*_]+$/, '');
  while (doi.endsWith(')') && doi.split('(').length < doi.split(')').length) {
    doi = doi.slice(0, -1).replace(/[.:!?*_]+$/, '');
  }
  return doi;
};

/**
 * Every arXiv ID and DOI in a text, in order and without overlaps. A bare
 * number with the shape of an ID counts unless a unit follows it.
 *
 * @param {string} text
 * @returns {Array<{kind: 'arxiv'|'doi', id: string, start: number, end: number}>}
 */
export function findCitedIds(text) {
  const source = String(text ?? '');
  const found = [];
  const add = (kind, id, start, length) => {
    const end = start + length;
    if (!found.some((f) => start < f.end && f.start < end)) found.push({ kind, id, start, end });
  };
  for (const m of source.matchAll(DOI)) {
    const doi = trimDoi(m[2]);
    const length = m[1].length + doi.length;
    const arxiv = doi.match(ARXIV_DOI);
    if (arxiv) add('arxiv', normalizeArxivId(arxiv[1]), m.index, length);
    else add('doi', doi.toLowerCase(), m.index, length);
  }
  for (const pattern of [MARKED_ID, BARE_OLD_ID, BARE_NEW_ID]) {
    for (const m of source.matchAll(pattern)) {
      const isValue =
        pattern === BARE_NEW_ID && !m[2] && UNIT_AFTER.test(source.slice(m.index + m[0].length));
      if (!isValue) add('arxiv', normalizeArxivId(m[1]), m.index, m[0].length);
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "math/0309136" also as "math.GT/0309136", and never part of a longer number.
const contains = (sourceText, id) =>
  new RegExp(
    `(?<!\\d|\\d\\.)${escapeRegex(id).replace('/', '(?:\\.[a-z]{2})?/')}(?!\\.?\\d)`,
    'i'
  ).test(sourceText);

/**
 * The cited IDs that are neither in `allowedIds` (normalized arXiv IDs) nor in
 * `sourceText`. A number that a paper states passes too, so a wavelength is not
 * mistaken for an ID. A null `sourceText` leaves DOIs unchecked.
 */
export function findUnknownIds(text, allowedIds, sourceText = null) {
  return findCitedIds(text).filter(
    ({ kind, id }) =>
      !allowedIds.has(id) && (sourceText === null ? kind === 'arxiv' : !contains(sourceText, id))
  );
}
