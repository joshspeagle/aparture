// Which step of a run reads and writes which file of the memory folder.

import { circle, line, svg, text } from './kit.js';

const STEPS = ['Fetch', 'Grade', 'Rank', 'Read', 'Write', 'Check', 'Propose', 'Save', 'You'];
const FILES = [
  ['profile.md', '.rrrrrr.w'],
  ['learned.md', '.rrrrrr.w'],
  ['config.json', 'rrrrrrrrw'],
  ['runs/', 'rrr.rrrw.'],
  ['notes/', '....rr.w.'],
  ['feedback.jsonl', '.rr.rrr.w'],
  ['profile-history/', '........w'],
];

export function memoryFigure(isWide) {
  const left = isWide ? 150 : 128;
  const width = isWide ? 640 : 600;
  const pitch = 34;
  const x = (i) => left + ((i + 0.5) * (width - left)) / STEPS.length;
  const y = (i) => 48 + i * pitch;
  let out = '';
  STEPS.forEach((step, i) => {
    out += text(x(i), 18, step, step === 'You' ? 's acc b' : 's ink b', ' text-anchor="middle"');
  });
  FILES.forEach(([file, marks], row) => {
    out += line(0, y(row) - pitch / 2, width, y(row) - pitch / 2, 'grid');
    out += text(0, y(row) + 4, file, 'mono ink');
    [...marks].forEach((mark, i) => {
      if (mark === 'r') out += circle(x(i), y(row), 5, 'ring');
      if (mark === 'w') out += circle(x(i), y(row), 6, 'dot-on');
    });
  });
  const key = y(FILES.length) + 2;
  out += line(0, key - pitch / 2 - 2, width, key - pitch / 2 - 2, 'grid');
  out += circle(8, key + 6, 5, 'ring') + text(20, key + 10, 'reads', 's ink');
  out += circle(84, key + 6, 6, 'dot-on') + text(96, key + 10, 'writes or changes', 's ink');
  return svg(width, key + 18, out);
}
