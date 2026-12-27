// The documentation repeats some numbers of the code and of its example in
// words, and it answers at the addresses that its pages had before December 2026.

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { REDIRECTS, redirectPage } from '../../docs/.vitepress/redirects.mjs';
import { readExample } from '../../docs/.vitepress/theme/figures/example.js';
import { RANKED_FROM, READ_FROM } from '../../docs/.vitepress/theme/figures/steps.js';
import { READ_MIN_FIT, SHORTLIST_MIN_FIT } from '../../lib/daily/choose.js';

const pageFile = (page) => path.resolve(__dirname, '../../docs', `${page}.md`);
const read = (page) => readFileSync(pageFile(page), 'utf8');

describe('the figures', () => {
  it('draw the thresholds that the run uses', () => {
    expect([RANKED_FROM, READ_FROM]).toEqual([SHORTLIST_MIN_FIT, READ_MIN_FIT]);
  });

  it('are described with the numbers of the example', () => {
    const { papers } = readExample();
    const fits = papers.filter((paper) => paper.isRead).map((paper) => paper.fit);
    const ranked = papers.filter((paper) => paper.fit >= RANKED_FROM).length;
    const all = papers.length;
    expect(read('concepts/run')).toContain(`${all}, ${all}, ${ranked} and ${fits.length}.`);
    const page = read('use/briefing');
    expect(page).toContain(`The ${all} invented papers`);
    expect(page).toContain(`from ${Math.min(...fits)} to ${Math.max(...fits)}`);
  });
});

describe('the old addresses', () => {
  it.each(Object.entries(REDIRECTS))('%s leads to %s', (from, to) => {
    const [page, anchor] = to.split('#');
    const address = `/aparture/${page}.html${anchor ? `#${anchor}` : ''}`;
    expect(redirectPage('/aparture/', to)).toContain(`url=${address}"`);
    expect(existsSync(pageFile(from))).toBe(false);
    if (anchor) expect(read(page)).toContain(` {#${anchor}}\n`);
    else expect(existsSync(pageFile(page))).toBe(true);
  });
});
