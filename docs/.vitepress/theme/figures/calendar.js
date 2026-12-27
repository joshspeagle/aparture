// arXiv's announcements over two weeks, and which of them each run covers.

import { arrow, circle, line, lines, rect, svg, text } from './kit.js';

const DAYS = [
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
];

// arXiv's schedule in Eastern Time: a batch closes at 14:00 on a weekday and is
// announced at 20:00 that day, or on Sunday when it closes on Friday.
// Positions are days from the first Sunday's midnight.
const at = (day, hour) => day + hour / 24;
const BATCHES = [
  [at(-3, 14), at(-2, 14), at(0, 20)],
  [at(-2, 14), at(1, 14), at(1, 20)],
  [at(1, 14), at(2, 14), at(2, 20)],
  [at(2, 14), at(3, 14), at(3, 20)],
  [at(3, 14), at(4, 14), at(4, 20)],
  [at(4, 14), at(5, 14), at(7, 20)],
  [at(5, 14), at(8, 14), at(8, 20)],
  [at(8, 14), at(9, 14), at(9, 20)],
  [at(9, 14), at(10, 14), at(10, 20)],
  [at(10, 14), at(11, 14), at(11, 20)],
];
// Runs at 8:00. The first covers the announcements since a run on Monday.
const RUNS = [at(1, 8), at(3, 8), at(4, 8), at(8, 8), at(11, 8)];

export function calendarFigure(isWide) {
  const width = isWide ? 720 : 560;
  const left = isWide ? 84 : 78;
  const x = (day) => left + (day * (width - left - 2)) / DAYS.length;
  const [submitted, announced, runs] = [54, 116, 206];
  let out = '';
  DAYS.forEach((name, i) => {
    if (name === 'Sat' || name === 'Sun') out += rect(x(i), 26, x(1) - x(0), 214, 'zone');
    out += text(x(i + 0.5), 16, name, 's mute', ' text-anchor="middle"');
    out += line(x(i), 26, x(i), 240, 'grid');
  });
  out += lines(0, submitted + 5, ['Submitted'], 's ink b');
  out += lines(0, announced + 5, ['Announced'], 's ink b');
  out += lines(0, runs + 5, ['Your runs'], 's ink b');
  const shown = BATCHES.filter(([, end]) => end > 0);
  shown.forEach(([start, end, evening], i) => {
    const from = Math.max(start, 0);
    out += rect(
      x(from) + 1,
      submitted - 6,
      x(end) - x(from) - 2,
      12,
      i % 2 ? 'span-b' : 'span-a',
      2
    );
    out += arrow(
      [
        [x((from + end) / 2), submitted + 8],
        [x(evening), announced - 9],
      ],
      'thin'
    );
  });
  const evenings = BATCHES.map(([, , evening]) => evening);
  for (const evening of evenings) out += circle(x(evening), announced, 5, 'dot-ink');
  RUNS.slice(1).forEach((day, i) => {
    const covered = evenings.filter((evening) => evening > RUNS[i] && evening < day);
    const [first, last] = [x(covered[0]), x(covered.at(-1))];
    const bracket = announced + 40;
    for (const evening of covered) {
      out += line(x(evening), announced + 9, x(evening), bracket, 'cover');
    }
    out += line(first, bracket, last, bracket, 'cover');
    out += arrow(
      [
        [last, bracket],
        [x(day), runs - 11],
      ],
      'cover'
    );
    out += rect(x(day) - 6, runs - 9, 12, 16, 'bar-on', 2);
    out += text(x(day), runs + 24, covered.length, 's ink b', ' text-anchor="middle"');
  });
  return svg(width, 242, out);
}
