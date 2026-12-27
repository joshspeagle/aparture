// The example day: every screened paper as one bar, the ones read in full, and
// the page that explains them.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { lines, path, rect, svg, text, wrap } from './kit.js';

const icon = readFileSync(
  fileURLToPath(new URL('../../../public/icon.svg', import.meta.url)),
  'utf8'
);
/** The logo's mark, in a 64-unit box. */
const mark = icon.slice(icon.indexOf('</style>') + 8, icon.lastIndexOf('</svg>'));

// Places and sizes on a wide page and on a phone.
const WIDE = {
  width: 564,
  height: 456,
  bar: { first: 52, pitch: 8.4, base: 24, scale: 1.75, most: 168 },
  lens: { x: 236, y: 196, size: 76 },
  page: { x: 348, y: 72, width: 212, height: 318, pad: 16 },
  headline: { classes: 'serif h ink', chars: 25, gap: 19 },
  entry: { first: 50, pitch: 38, chars: 31 },
  graded: ['graded from their abstracts'],
  noteX: 348,
};
const NARROW = {
  width: 360,
  height: 464,
  bar: { first: 66, pitch: 7.7, base: 14, scale: 1, most: 100 },
  lens: { x: 128, y: 212, size: 52 },
  page: { x: 202, y: 72, width: 157, height: 362, pad: 11 },
  headline: { classes: 'serif s b ink', chars: 20, gap: 16 },
  entry: { first: 42, pitch: 50, chars: 21 },
  graded: ['graded from', 'their abstracts'],
  noteX: 134,
};

export function dayFigure({ papers, briefing }, isWide) {
  const { width, height, bar, lens, page, headline, entry, graded, noteX } = isWide ? WIDE : NARROW;
  const read = papers.filter((paper) => paper.isRead);
  // arXiv lists papers in no useful order, so the order here is mixed as well.
  const listed = papers
    .map((paper, i) => ({ ...paper, key: (i * i * 7 + i * 13) % 101 }))
    .sort((a, b) => a.key - b.key);
  const [cx, cy] = [lens.x + lens.size / 2, lens.y + lens.size / 2];
  const title = wrap(briefing.headline, headline.chars);
  const pageEdge = page.x - 1;

  let bars = '';
  let rays = '';
  listed.forEach((paper, i) => {
    const y = bar.first + i * bar.pitch;
    const length = Math.min(bar.most, bar.base + paper.title.length * bar.scale);
    bars += rect(0, y, length, 3.6, paper.isRead ? 'bar-on' : 'bar-off', 1.8);
    if (!paper.isRead) return;
    const bend = (length + cx) / 2;
    const from = y + 1.8;
    rays += path(`M${length + 5} ${from}C${bend} ${from} ${bend} ${cy} ${cx - 20} ${cy}`, 'ray');
  });

  let entries = '';
  read.forEach((paper, rank) => {
    const { short } = briefing.themes
      .flatMap((theme) => theme.papers)
      .find(({ id }) => id === paper.id);
    const y = page.y + entry.first + title.length * headline.gap + rank * entry.pitch;
    const bend = (cx + pageEdge) / 2;
    rays += path(
      `M${cx + 20} ${cy}C${bend} ${cy} ${bend} ${y - 4} ${pageEdge} ${y - 4}`,
      rank === 0 ? 'ray ray-first' : 'ray'
    );
    const classes = rank === 0 ? 's ink b' : 's mute';
    entries += lines(page.x + page.pad, y, wrap(short, entry.chars), classes, 14);
  });

  return svg(
    width,
    height,
    text(0, 18, `${papers.length} new papers`, 'm ink b') +
      lines(0, 36, graded, 's mute', 16) +
      text(page.x, 18, `${read.length} read in full`, 'm ink b') +
      text(page.x, 36, 'explained on one page', 's mute') +
      bars +
      rays +
      rect(lens.x + 4, lens.y + 4, lens.size - 8, lens.size - 4, 'ground') +
      `<g transform="translate(${lens.x} ${lens.y}) scale(${lens.size / 64})" class="ap-logo">${mark}</g>` +
      rect(page.x, page.y, page.width, page.height, 'sheet', 3) +
      lines(page.x + page.pad, page.y + 28, title, headline.classes, headline.gap) +
      entries +
      text(noteX, page.y + page.height + 22, 'The first entry is the one to open.', 's mute')
  );
}
