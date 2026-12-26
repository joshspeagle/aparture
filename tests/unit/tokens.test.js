import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(resolve(here, '../../styles/tokens.css'), 'utf8');

// Each token must be DEFINED (name followed by a colon) in all four token
// blocks: :root, @media dark :root, [data-theme='light'], [data-theme='dark'].
const TOKENS = [
  '--aparture-surface-2',
  '--aparture-border',
  '--aparture-border-light',
  '--aparture-info-soft',
  '--aparture-info-border',
  '--aparture-info-text',
  '--aparture-text-3xl',
  '--aparture-accent-text',
];

describe('design tokens are defined in all four theme blocks', () => {
  it.each(TOKENS)('%s defined exactly 4 times (once per block)', (token) => {
    // `--aparture-border\s*:` will NOT match `--aparture-border-light:`
    // (next char is `-`, not whitespace/colon), so counts stay independent.
    const count = (css.match(new RegExp(`${token}\\s*:`, 'g')) || []).length;
    expect(count).toBe(4);
  });
});

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('text keeps a contrast of 4.5:1', () => {
  it.each(['light', 'dark'])('%s theme', (theme) => {
    const block = css.split(`[data-theme='${theme}'] {`)[1].split('}')[0];
    const token = (name) => new RegExp(`--aparture-${name}: (#\\w{6});`).exec(block)[1];
    for (const ground of ['bg', 'surface', 'surface-2']) {
      for (const text of ['ink', 'mute', 'accent-text']) {
        expect(contrast(token(text), token(ground)), `${text} on ${ground}`).toBeGreaterThan(4.5);
      }
    }
    expect(contrast('#ffffff', token('accent')), 'white on accent').toBeGreaterThan(4.5);
  });
});
