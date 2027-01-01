// The documentation repeats some numbers of the code and of its example in
// words, and it answers at the addresses that its pages had before December 2026.

import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { REDIRECTS, redirectPage } from '../../docs/.vitepress/redirects.mjs';
import { drawFigures } from '../../docs/.vitepress/theme/figures/index.js';
import { readExample } from '../../docs/.vitepress/theme/figures/example.js';
import { RANKED_FROM, READ_FROM, STRONG_FROM } from '../../docs/.vitepress/theme/figures/steps.js';
import { READ_MIN_FIT, READ_MIN_STRENGTH, SHORTLIST_MIN_FIT } from '../../lib/daily/choose.js';

const docsRoot = path.resolve(__dirname, '../../docs');
const pageFile = (page) => path.resolve(docsRoot, `${page}.md`);
const read = (page) => readFileSync(pageFile(page), 'utf8');

function markdownPages(dir = docsRoot, prefix = '') {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['.vitepress', 'node_modules', 'public', 'example'].includes(entry.name)) continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...markdownPages(path.join(dir, entry.name), rel));
    else if (entry.name.endsWith('.md')) out.push(rel.slice(0, -3));
  }
  return out;
}

const stripFences = (markdown) => markdown.replace(/^```[\s\S]*?^```/gm, '');

function headingAnchors(markdown) {
  const anchors = new Set();
  const withoutFences = stripFences(markdown);
  for (const match of withoutFences.matchAll(/^#{1,6}\s+(.+)$/gm)) {
    const raw = match[1].trim();
    const explicit = raw.match(/\{#([a-z0-9-]+)\}\s*$/i);
    if (explicit) {
      anchors.add(explicit[1].toLowerCase());
      continue;
    }
    let slug = raw
      .replace(/`([^`]*)`/g, '$1')
      .replace(/<[^>]+>/g, '')
      .toLowerCase()
      .replace(/(\w)\.(\w)/g, '$1-$2')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-');
    // VitePress prepends an underscore when an auto-generated slug begins with a digit.
    if (/^\d/.test(slug)) slug = `_${slug}`;
    if (slug) anchors.add(slug);
  }
  return anchors;
}

describe('the figures', () => {
  it('draw the thresholds that the run uses', () => {
    expect([RANKED_FROM, READ_FROM, STRONG_FROM]).toEqual([
      SHORTLIST_MIN_FIT,
      READ_MIN_FIT,
      READ_MIN_STRENGTH,
    ]);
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

  it('build SVG strings without throwing', () => {
    const figures = drawFigures();
    expect(Object.keys(figures).length).toBeGreaterThan(0);
    for (const value of Object.values(figures)) {
      expect(typeof value.wide).toBe('string');
      expect(value.wide).toContain('<svg');
      expect(typeof value.narrow).toBe('string');
      expect(value.narrow).toContain('<svg');
    }
  });
});

describe('internal docs links and anchors', () => {
  it('resolve across all markdown pages and HomeHero.vue', () => {
    const pages = markdownPages();
    const anchorMap = new Map(pages.map((p) => [p, headingAnchors(read(p))]));
    const broken = [];
    for (const page of pages) {
      const content = stripFences(read(page));
      for (const match of content.matchAll(/\]\(([^)]+)\)/g)) {
        const target = match[1].trim().split(/\s+/)[0];
        if (/^(https?:|mailto:)/.test(target)) continue;
        if (target.startsWith('/aparture/')) {
          const publicPath = path.join(docsRoot, 'public', target.slice('/aparture/'.length));
          if (!existsSync(publicPath)) broken.push(`${page}: ${target}`);
          continue;
        }
        const [rawPage, anchor] = target.split('#');
        const resolved = rawPage ? rawPage.replace(/^\//, '').replace(/\.html$/, '') : page;
        if (!anchorMap.has(resolved)) {
          broken.push(`${page}: missing page for ${target}`);
          continue;
        }
        if (anchor && !anchorMap.get(resolved).has(anchor.toLowerCase())) {
          broken.push(`${page}: missing anchor #${anchor} in ${resolved}`);
        }
      }
      for (const match of content.matchAll(/href="(\/[^"]+)"/g)) {
        const target = match[1];
        const rel = target.startsWith('/aparture/')
          ? target.slice('/aparture/'.length)
          : target.slice(1);
        const publicPath = path.join(docsRoot, 'public', rel.split('#')[0]);
        const mdPath = rel.split('#')[0].replace(/\.html$/, '');
        if (!existsSync(publicPath) && !anchorMap.has(mdPath)) {
          broken.push(`${page}: missing HTML href target ${target}`);
        }
      }
    }
    const hero = readFileSync(
      path.resolve(docsRoot, '.vitepress/theme/components/HomeHero.vue'),
      'utf8'
    );
    for (const match of hero.matchAll(/withBase\('([^']+)'\)/g)) {
      const href = match[1];
      expect(href).toMatch(/\.html$/);
      const target = href.replace(/^\//, '').replace(/\.html$/, '');
      expect(anchorMap.has(target)).toBe(true);
    }
    expect(broken).toEqual([]);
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
