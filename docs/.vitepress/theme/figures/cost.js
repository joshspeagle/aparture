// What one run costs with each provider's default models, by the rules of the
// spending limit. The pages on keys hold the same figures as a table, and
// tests/unit/modelTables.test.js compares the two.

import { callCost } from '../../../../lib/analyzer/costEstimate.js';
import { STAGE_MODELS } from '../../../../utils/models.js';
import { line, rect, svg, text } from './kit.js';

// A planned run: 100 abstracts, 12 papers of 30,000 tokens, a ranking of 60
// papers and one correction. The checks are two that compare the briefing with its
// sources, one as a new reader, and one of the correction. `tokensOut` is the allowance that the limit holds
// back for a reply (lib/daily).
export const STEPS = {
  reading: { calls: 12, tokensIn: 30_000, tokensOut: 5_000 },
  writing: { calls: 2, tokensIn: 56_000, tokensOut: 20_000 },
  grading: { calls: 3, tokensIn: 16_500, tokensOut: 10_000 },
  checking: { calls: 4, tokensIn: 35_500, tokensOut: 10_000 },
  ranking: { calls: 1, tokensIn: 32_000, tokensOut: 10_000 },
};

export const costOf = (provider) =>
  Object.fromEntries(
    Object.entries(STEPS).map(([step, { calls, ...tokens }]) => [
      step,
      calls * callCost(STAGE_MODELS[provider][step], tokens),
    ])
  );

// The steps that cost little share one part of the bar.
const PARTS = [
  ['reading', ['reading']],
  ['writing', ['writing']],
  ['grading, ranking, checking', ['grading', 'ranking', 'checking']],
];

export function costFigure(isWide) {
  const width = isWide ? 640 : 360;
  const left = isWide ? 92 : 0;
  const providers = Object.keys(STAGE_MODELS)
    .map((name) => {
      const cost = costOf(name);
      const parts = PARTS.map(([, steps]) => steps.reduce((sum, step) => sum + cost[step], 0));
      return { name, parts, total: parts.reduce((a, b) => a + b) };
    })
    .sort((a, b) => b.total - a.total);
  const scale = (width - left - 48) / providers[0].total;
  const pitch = isWide ? 40 : 52;
  const top = isWide ? 34 : 62;
  let out = '';
  providers.forEach(({ name, parts, total }, row) => {
    const y = top + row * pitch;
    out += text(0, isWide ? y + 15 : y - 7, name, 's ink b');
    let x = left;
    parts.forEach((dollars, i) => {
      const wide = dollars * scale;
      out += rect(x, y, wide - 1.5, 22, `part-${i}`, 1);
      if (row === 0) {
        // The last label is longer than its part, so it ends at the right edge,
        // and on a phone it stands above the others.
        const isLast = i === 2;
        const at = isLast ? width : x;
        const end = isLast ? ' text-anchor="end"' : '';
        const labelY = isWide ? y - 9 : y - (isLast ? 48 : 26);
        out += text(at, labelY, PARTS[i][0], 's mute', end);
      }
      x += wide;
    });
    out += text(x + 6, y + 16, `$${total.toFixed(2)}`, 's ink b');
  });
  const bottom = top + providers.length * pitch - 10;
  out += line(left, top - 4, left, bottom, 'rule-ink');
  return svg(width, bottom + 4, out);
}
