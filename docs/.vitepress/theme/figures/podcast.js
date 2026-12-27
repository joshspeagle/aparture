// The two ways from a briefing to an episode.

import { arrow, box, lines, rect, svg, text } from './kit.js';

const NOTEBOOK = [
  ['ZIP file', ['the briefing, the plan,', 'one file for each paper,', 'and a prompt to paste']],
  ['Gemini Notebook', ['you upload the files,', 'and its two hosts', 'discuss the papers']],
];
const OWN = [
  ['Script', ['two hosts, written and', 'edited, then compared', 'with the papers']],
  ['Voices', ['Google, ElevenLabs or a', 'speech service of', 'your own']],
];

export function podcastFigure(isWide) {
  if (isWide) {
    const row = (y, stages, isMain) =>
      stages.map((stage, i) => box(290 + i * 218, y, 194, 92, stage, isMain)).join('') +
      arrow([
        [486, y + 46],
        [506, y + 46],
      ]);
    return svg(
      704,
      238,
      box(1, 73, 160, 92, ['Briefing', ['with the notes on', 'the papers that it', 'explains']]) +
        text(290, 14, 'Made in Gemini Notebook, the default', 's acc b') +
        row(24, NOTEBOOK, true) +
        text(290, 136, 'Made by Aparture, in the app', 's ink b') +
        row(144, OWN, false) +
        arrow([
          [163, 119],
          [226, 119],
          [226, 70],
          [286, 70],
        ]) +
        arrow([
          [163, 119],
          [226, 119],
          [226, 190],
          [286, 190],
        ]) +
        rect(190, 98, 72, 40, 'ground') +
        lines(196, 115, ['a plan of', 'the episode'], 's ink', 16)
    );
  }
  const stack = (y, stages, isMain) =>
    stages.map((stage, i) => box(1, y + i * 112, 300, 92, stage, isMain)).join('') +
    arrow([
      [150, y + 94],
      [150, y + 110],
    ]);
  return svg(
    360,
    636,
    box(1, 1, 300, 76, [
      'Briefing',
      ['with the notes on the papers that', 'it explains. A model plans the episode'],
    ]) +
      text(0, 112, 'Made in Gemini Notebook, the default', 's acc b') +
      stack(124, NOTEBOOK, true) +
      text(0, 378, 'Made by Aparture, in the app', 's ink b') +
      stack(390, OWN, false)
  );
}
