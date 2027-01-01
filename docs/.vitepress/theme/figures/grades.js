// Fit against Strength for every paper of the example run.

import { circle, line, rect, svg, text } from './kit.js';
import { RANKED_FROM, READ_FROM, STRONG_FROM } from './steps.js';

export function gradesFigure({ papers, briefing }, isWide) {
  const [width, height] = isWide ? [640, 340] : [360, 380];
  const plot = { left: 34, right: width - 12, top: 30, bottom: height - 44 };
  const x = (fit) => plot.left + (fit / 10) * (plot.right - plot.left);
  const y = (strength) => plot.bottom - (strength / 10) * (plot.bottom - plot.top);
  const ticks = [0, 2, 4, 6, 8, 10];
  let out = rect(x(READ_FROM), plot.top, x(10) - x(READ_FROM), y(STRONG_FROM) - plot.top, 'zone');
  for (const tick of ticks) {
    out += line(plot.left, y(tick), plot.right, y(tick), 'grid');
    out += text(plot.left - 8, y(tick) + 4, tick, 's mute', ' text-anchor="end"');
    out += text(x(tick), plot.bottom + 17, tick, 's mute', ' text-anchor="middle"');
  }
  for (const [at, words, bottom] of [
    [RANKED_FROM, 'ranked', plot.bottom],
    [READ_FROM, 'can be read in full', y(STRONG_FROM)],
  ]) {
    out += line(x(at), plot.top, x(at), bottom, 'limit');
    out += text(x(at) + 5, plot.top - 8, words, 's ink');
  }
  out += line(x(READ_FROM), y(STRONG_FROM), x(10), y(STRONG_FROM), 'limit');
  // The papers that were read come last, on top of the others.
  for (const paper of [...papers].sort((a, b) => a.isRead - b.isRead)) {
    out += circle(
      x(paper.fit),
      y(paper.strength),
      paper.isRead ? 5.5 : 4,
      paper.isRead ? 'dot-on' : 'dot-off'
    );
  }
  const first = papers.find((paper) => paper.isRead);
  out += text(
    x(first.fit) + 6,
    y(first.strength) - 12,
    'the one to open',
    's acc b',
    ' text-anchor="end"'
  );
  const missed = papers.find((paper) => paper.id === briefing.missed[0].id);
  out += line(x(missed.fit), y(missed.strength) + 6, x(missed.fit), y(3) - 10, 'rule-ink');
  out += text(x(missed.fit) + 2, y(3) + 4, 'nearly made it', 's ink', ' text-anchor="end"');
  out += text(plot.left - 26, 14, 'Strength', 's ink b');
  out += text(plot.right, height - 8, 'Fit', 's ink b', ' text-anchor="end"');
  return svg(width, height, out);
}
