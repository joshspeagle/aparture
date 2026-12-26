// What the prompts of the daily run say about a paper, and the order they say it in.

import { createHash } from 'node:crypto';
import { shortAuthors } from '../shortAuthors.js';

const EARLIER_PAPERS = 2;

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
    `${shortAuthors(paper.authors)} | ${paper.categories.join(' ')}`,
    '',
    paper.abstract || 'No abstract.',
    '',
    ...(grades ? [grades] : []),
    ...recall(paper, EARLIER_PAPERS).map((found) => `Earlier: ${found.paper.line}`),
  ];
  return lines.join('\n').trim();
}
