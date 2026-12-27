// How a briefing and the reader's reactions feed the next run.

import { arrow, box, rect, svg, text } from './kit.js';

const STAGES = [
  ['Memory folder', ['profile and rules,', 'earlier papers, notes,', 'and reactions']],
  ['Run', ['grades every abstract,', 'reads the best in full,', 'writes and checks']],
  ['Briefing', ['says what is new,', 'which paper to open,', 'and what it left out']],
  ['You', ['star, skip, comment,', 'and accept or decline', 'a proposed edit']],
];

export function loopFigure(isWide) {
  if (isWide) {
    const [width, height, gap] = [162, 94, 24];
    const x = (i) => i * (width + gap);
    const middle = 1 + height / 2;
    return svg(
      720,
      150,
      STAGES.map((stage, i) => box(x(i) + 1, 1, width - 2, height, stage, i === 3)).join('') +
        [0, 1, 2]
          .map((i) =>
            arrow([
              [x(i) + width + 2, middle],
              [x(i + 1) - 1, middle],
            ])
          )
          .join('') +
        arrow([
          [x(3) + width / 2, height + 3],
          [x(3) + width / 2, 128],
          [width / 2, 128],
          [width / 2, height + 5],
        ]) +
        rect(222, 116, 276, 24, 'ground') +
        text(
          360,
          132,
          'saved, so that the next run starts from it',
          's ink',
          ' text-anchor="middle"'
        )
    );
  }
  const [width, height, gap] = [300, 94, 26];
  const y = (i) => i * (height + gap) + 1;
  return svg(
    360,
    y(3) + height + 2,
    STAGES.map((stage, i) => box(1, y(i), width, height, stage, i === 3)).join('') +
      [0, 1, 2]
        .map((i) =>
          arrow([
            [150, y(i) + height + 2],
            [150, y(i + 1) - 1],
          ])
        )
        .join('') +
      arrow([
        [width + 3, y(3) + height / 2],
        [334, y(3) + height / 2],
        [334, y(0) + height / 2],
        [width + 5, y(0) + height / 2],
      ]) +
      text(
        0,
        0,
        'saved for the next run',
        's ink',
        ` text-anchor="middle" transform="translate(346 ${y(1) + 105}) rotate(90)"`
      )
  );
}
