// The reactions in the example's memory folder, and the rule that they led to.

import { arrow, circle, line, lines, rect, svg, text, wrap } from './kit.js';

const short = (day) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
const STAR = `M${Array.from({ length: 10 }, (_, i) => {
  const [r, angle] = [i % 2 ? 2.9 : 7, (i * Math.PI) / 5];
  return `${(r * Math.sin(angle)).toFixed(2)} ${(-r * Math.cos(angle)).toFixed(2)}`;
}).join('L')}Z`;

export function reactionsFigure({ reactions, runs, day, briefing }, isWide) {
  const cited = new Set(briefing.edit.papers);
  const byRun = new Map(runs.map((run) => [run, []]));
  for (const { run, type, id, text: words } of reactions) {
    if (type === 'comment') byRun.get(run).at(-1).words = words;
    else byRun.get(run).push({ id, type });
  }
  const width = isWide ? 640 : 360;
  const pitch = 128; // Between two briefings, on a wide page.
  const mark = ({ id, type, words }, x, y) => {
    const isCited = cited.has(id);
    const sign =
      type === 'star'
        ? `<path transform="translate(${x + 7} ${y - 4})" d="${STAR}" class="${isCited ? 'star-on' : 'star-off'}"/>`
        : line(x + 2, y - 9, x + 12, y + 1, 'skip') + line(x + 12, y - 9, x + 2, y + 1, 'skip');
    const label = type === 'star' ? 'star' : `skip: “${words}”`;
    return sign + text(x + 21, y, label, isCited ? 's ink' : 's mute');
  };
  let out = '';
  const rule = briefing.edit.replace.replace(/^- /, '');
  if (isWide) {
    out += line(6, 34, 5 * pitch - 12, 34, 'thread');
    [...byRun].forEach(([run, marks], i) => {
      out += text(i * pitch, 16, short(run), 's ink b');
      out += circle(i * pitch + 6, 34, 5, 'dot-ink');
      if (marks.length === 0) out += text(i * pitch, 64, 'no reaction', 's mute');
      marks.forEach((entry, row) => (out += mark(entry, i * pitch, 64 + row * 22)));
    });
    const x = 4 * pitch;
    out += text(x, 16, short(day), 's ink b') + circle(x + 6, 34, 5, 'dot-on');
    out += lines(x, 64, ['the briefing', 'proposes a rule'], 's ink', 17);
    out += arrow([
      [x + 6, 92],
      [x + 6, 134],
    ]);
    out += rect(1, 136, 638, 62, 'box box-you', 6);
    out += text(16, 158, 'Proposed for your rules, under Selection', 's mute');
    out += text(16, 180, rule, 's ink');
    return svg(width, 200, out);
  }
  let y = 14;
  const dots = [];
  for (const [run, marks] of byRun) {
    dots.push([y - 4, 'dot-ink']);
    out += text(22, y, short(run), 's ink b');
    if (marks.length === 0) out += text(84, y, 'no reaction', 's mute');
    marks.forEach((entry, row) => (out += mark(entry, 84, y + row * 21)));
    y += Math.max(1, marks.length) * 21 + 8;
  }
  dots.push([y - 4, 'dot-on']);
  out += text(22, y, short(day), 's ink b') + text(84, y, 'the briefing proposes a rule', 's ink');
  out = line(7, dots[0][0], 7, dots.at(-1)[0], 'thread') + out;
  for (const [at, kind] of dots) out += circle(7, at, 5, kind);
  out += rect(1, y + 14, 358, 104, 'box box-you', 6);
  out += text(14, y + 36, 'Proposed for your rules, under Selection', 's mute');
  out += lines(14, y + 57, wrap(rule, 51), 's ink', 19);
  return svg(width, y + 120, out);
}
