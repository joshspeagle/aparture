// The steps of a run, with the number of papers that the example run had at each.

import { circle, line, lines, rect, svg, text } from './kit.js';

// lib/daily/choose.js
export const RANKED_FROM = 3;
export const READ_FROM = 6;
export const STRONG_FROM = 7;

export function stepsFigure({ papers }, isWide) {
  const ranked = papers.filter((paper) => paper.fit >= RANKED_FROM).length;
  const read = papers.filter((paper) => paper.isRead).length;
  const rows = [
    [
      'Fetch',
      papers.length,
      'Every announcement since the last run',
      'Papers screened before are left out',
    ],
    [
      'Grade',
      papers.length,
      'Fit, Strength and a reason for each',
      'A paper without a grade is named',
    ],
    [
      'Rank',
      ranked,
      `Those with a Fit of ${RANKED_FROM} or higher, in order`,
      `A full read needs a Fit of ${READ_FROM} and a Strength of ${STRONG_FROM}`,
    ],
    [
      'Read',
      read,
      'The whole text of each chosen paper',
      'A script looks for each quote in the text',
    ],
    [
      'Write',
      0,
      'One page about the papers that were read',
      'Only papers that were read are explained',
    ],
    ['Check', 0, 'A script, and calls to a model', 'What stays wrong is named on the page'],
    ['Propose', 0, 'One edit to your profile or rules', 'Only when your reactions give a reason'],
    ['Save', 0, 'Grades, notes and briefing', 'The next run starts from them'],
  ];
  const pitch = isWide ? 52 : 74;
  const barAt = isWide ? 92 : 28;
  const most = isWide ? 150 : 210;
  const textAt = isWide ? 300 : 28;
  let out = line(7, 16, 7, 16 + pitch * (rows.length - 1), 'thread');
  rows.forEach(([name, count, what, rule], i) => {
    const y = 16 + i * pitch;
    out += circle(7, y, 5, count ? 'dot-on' : 'dot-ink');
    out += text(28, y + 5, name, 'serif h ink');
    if (count) {
      const width = (most * count) / papers.length;
      const at = isWide ? barAt : 92;
      out += rect(at, y - 5, width, 11, 'bar-on', 2);
      out += text(at + width + 7, y + 5, count, 's ink b');
    }
    out += isWide
      ? lines(textAt, y - 3, [what], 's ink') + text(textAt, y + 15, rule, 's mute')
      : text(28, y + 25, what, 's ink') + text(28, y + 42, rule, 's mute');
  });
  return svg(isWide ? 640 : 360, 16 + pitch * (rows.length - 1) + (isWide ? 26 : 50), out);
}
