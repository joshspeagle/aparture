// What the prompts of the daily run say about a paper, and the order they say it in.

import { createHash } from 'node:crypto';
import { shortAuthors } from '../shortAuthors.js';

const EARLIER_PAPERS = 2;

// The skill compares names in the same way (`plain_name` in aparture.py).
const plainName = (name) =>
  name
    .replace(/\([^)]*\)/g, ' ')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The reader's names from config.json. Throws when they are not a list of names. */
export function readAuthorNames(config) {
  const authorNames = config.authorNames ?? [];
  if (Array.isArray(authorNames) && authorNames.every((name) => typeof name === 'string')) {
    return authorNames;
  }
  throw new Error('`authorNames` in config.json has to be a list of names.');
}

/** Whether one of the reader's names (`authorNames` in config.json) is among the authors. */
export function isOwn({ authors }, names) {
  const mine = new Set(names.map(plainName).filter(Boolean));
  return (authors ?? []).some((author) => mine.has(plainName(author)));
}

/** The papers in a random order that the seed fixes. */
export function shuffled(papers, seed) {
  const key = ({ id }) => createHash('sha256').update(`${seed} ${id}`).digest('hex');
  const keyed = papers.map((paper) => ({ paper, key: key(paper) }));
  return keyed.sort((a, b) => (a.key < b.key ? -1 : 1)).map(({ paper }) => paper);
}

/** Title, authors, categories and abstract, then `grades` and the closest earlier papers. */
export function describePaper(paper, recall, grades) {
  const lines = [
    paper.title,
    `${shortAuthors(paper.authors)} | ${paper.categories.join(' ')}${paper.own ? ' | by the reader' : ''}`,
    '',
    paper.abstract || 'No abstract.',
    '',
    ...(grades ? [grades] : []),
    ...recall(paper, EARLIER_PAPERS).map((found) => `Earlier: ${found.paper.line}`),
  ];
  return lines.join('\n').trim();
}
