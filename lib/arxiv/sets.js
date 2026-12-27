// lib/arxiv/sets.js
//
// The top-level OAI-PMH set that holds each arXiv archive. The lists are kept by
// hand because the archives are stable, and asking arXiv for them (ListSets)
// would add a request that can fail.

import { ArxivUnknownCategoryError } from './errors.js';

// Archives in the OAI set "physics", such as astro-ph.
const PHYSICS_ARCHIVES = new Set([
  'astro-ph',
  'cond-mat',
  'gr-qc',
  'hep-ex',
  'hep-lat',
  'hep-ph',
  'hep-th',
  'math-ph',
  'nlin',
  'nucl-ex',
  'nucl-th',
  'physics',
  'quant-ph',
]);

// Archives that are a top-level set of their own (cs.AI is in "cs").
const FLAT_PREFIXES = new Set(['cs', 'econ', 'eess', 'math', 'q-bio', 'q-fin', 'stat']);

function prefixOf(subcategory) {
  const [archive] = subcategory.split('.');
  if (FLAT_PREFIXES.has(archive)) return archive;
  if (PHYSICS_ARCHIVES.has(archive)) return 'physics';
  return null;
}

/** The categories by top-level set, such as `{ cs: ['cs.AI', 'cs.LG'] }`. */
export function groupByPrefix(subcategories) {
  const groups = {};
  for (const sc of subcategories) {
    const prefix = prefixOf(sc);
    if (!prefix) throw new ArxivUnknownCategoryError(sc);
    if (!groups[prefix]) groups[prefix] = [];
    groups[prefix].push(sc);
  }
  return groups;
}
