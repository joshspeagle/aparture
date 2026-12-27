// OAI-PMH <record> parser for metadataPrefix=arXivRaw. Returns null for
// records missing <id> or a parseable v1 <date>.
//
// Why arXivRaw and not arXiv: arXiv's `arXiv` metadata format puts an
// announcement-related date in <created> that does NOT correspond to v1
// submission. Re-announced papers (v2+ that re-trigger announcement)
// surface a <created> date in the current OAI window even though their
// original submission predates it, mixing replacements with new papers. arXivRaw
// exposes a <version version="vN"><date> per version, so we can take v1's
// date as the canonical published date.

import { ArxivParseError } from './errors.js';
import { decodeTexAccents } from './texAccents.js';

const cleanText = (s) => (s ?? '').replace(/\s+/g, ' ').trim();

function getDirectChild(parent, name) {
  for (const child of parent.children) {
    if (child.localName === name || child.tagName === name) return child;
  }
  return null;
}

// Parses RFC-2822 date ("Mon, 18 Sep 2023 07:56:40 GMT") to an ISO timestamp.
function rfc2822ToIso(rfc) {
  if (!rfc) return null;
  const ts = Date.parse(rfc);
  return Number.isNaN(ts) ? null : new Date(ts).toISOString();
}

// Drop balanced (...) groups. In arXivRaw author strings they hold
// affiliations, either per author ("A. Smith (MIT)") or as numbered keys plus
// a trailing block ("A. Smith (1), B. Jones (2) ((1) MIT, (2) Caltech)"),
// whose inner commas would otherwise split into bogus authors.
function stripParenthesized(text) {
  let out = '';
  let depth = 0;
  for (const ch of text) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) out += ch;
  }
  return out;
}

const NAME_SUFFIX = /^(?:Jr|Sr)\.?$|^(?:II|III|IV)$/;

// arXivRaw <authors> is a single comma/and-separated string, with TeX
// accents and parenthesized affiliations. Returns plain names.
function parseAuthorsString(text) {
  if (!text) return [];
  const parts = cleanText(stripParenthesized(decodeTexAccents(text)))
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+/)
    .map((a) => a.trim())
    .filter(Boolean);
  // A comma also precedes generational suffixes ("Smith, Jr."); reattach them.
  const names = [];
  for (const part of parts) {
    if (NAME_SUFFIX.test(part) && names.length > 0) names[names.length - 1] += `, ${part}`;
    else names.push(part);
  }
  return names;
}

function getCategories(arxivEl) {
  const categoriesEl = getDirectChild(arxivEl, 'categories');
  if (!categoriesEl) return [];
  return categoriesEl.textContent.trim().split(/\s+/).filter(Boolean);
}

/**
 * @param {Element} record   OAI-PMH <record> element
 * @returns {import('./types.js').Paper | null}
 */
export function parseOaiRecord(record) {
  const metadata = record.getElementsByTagName('metadata')[0];
  if (!metadata) return null;
  const arxivEl = metadata.getElementsByTagName('arXivRaw')[0];
  if (!arxivEl) return null;

  const id = arxivEl.getElementsByTagName('id')[0]?.textContent?.trim();
  if (!id) return null;

  const versionEls = Array.from(arxivEl.getElementsByTagName('version'));
  if (versionEls.length === 0) {
    throw new ArxivParseError(`OAI arXivRaw record ${id} has no <version> elements`);
  }

  let submitted = null;
  let latest = null;
  for (const v of versionEls) {
    const seq = v.getAttribute('version');
    const dateText = v.getElementsByTagName('date')[0]?.textContent?.trim();
    const iso = rfc2822ToIso(dateText);
    if (!iso) continue;
    if (seq === 'v1') submitted = iso;
    if (latest === null || iso > latest) latest = iso;
  }
  if (!submitted) return null;

  const title = cleanText(
    decodeTexAccents(arxivEl.getElementsByTagName('title')[0]?.textContent ?? '')
  );
  const abstract = cleanText(arxivEl.getElementsByTagName('abstract')[0]?.textContent ?? '');
  const authors = parseAuthorsString(arxivEl.getElementsByTagName('authors')[0]?.textContent ?? '');
  const categories = getCategories(arxivEl);
  // Author comments carry pages, venue, code links and sometimes which
  // figure holds the key result; the license decides whether figures may be
  // reproduced. Both are absent on many records.
  const comments = cleanText(arxivEl.getElementsByTagName('comments')[0]?.textContent ?? '');
  const license = arxivEl.getElementsByTagName('license')[0]?.textContent?.trim() ?? '';

  // The date arXiv announced this version of the record (YYYY-MM-DD, UTC).
  const announced = record.getElementsByTagName('datestamp')[0]?.textContent?.trim().slice(0, 10);

  return {
    id,
    title,
    abstract,
    authors,
    published: submitted.slice(0, 10),
    submitted,
    updated: latest.slice(0, 10),
    ...(announced ? { announced } : {}),
    revised: versionEls.length > 1,
    categories,
    pdfUrl: `https://arxiv.org/pdf/${id}`,
    fetchedCategory: '',
    comments: comments || null,
    license: license || null,
  };
}
