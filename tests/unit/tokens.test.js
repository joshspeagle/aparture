import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(resolve(here, '../../styles/tokens.css'), 'utf8');

// Each token must be DEFINED (name followed by a colon) in all four token
// blocks: :root, @media dark :root, [data-theme='light'], [data-theme='dark'].
const TOKENS = [
  '--aparture-hairline',
  '--aparture-warning-text',
  '--aparture-danger-text',
  '--aparture-accent-text',
  '--aparture-field-border',
];

describe('design tokens are defined in all four theme blocks', () => {
  it.each(TOKENS)('%s defined exactly 4 times (once per block)', (token) => {
    const count = (css.match(new RegExp(`${token}\\s*:`, 'g')) || []).length;
    expect(count).toBe(4);
  });
});

const parse = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
// A colour drawn with an opacity over a ground, both as RGB.
const over = (rgb, opacity, ground) => rgb.map((v, i) => v * opacity + ground[i] * (1 - opacity));

function luminance(rgb) {
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const tokensAfter = (selector, from = 0) => {
  const block = css.slice(css.indexOf(`${selector} {`, from)).split('}')[0];
  return Object.fromEntries(
    [...block.matchAll(/--aparture-([\w-]+): (#\w{6});/g)].map(([, name, hex]) => [
      name,
      parse(hex),
    ])
  );
};
const THEMES = {
  light: tokensAfter("[data-theme='light']"),
  dark: tokensAfter("[data-theme='dark']"),
};
// The active entry of the sidebar has the third one.
const GROUNDS = ['bg', 'surface', 'sidebar-active'];

const components = resolve(here, '../../components');
const sources = readdirSync(components, { recursive: true })
  .filter((file) => file.endsWith('.jsx'))
  .map((file) => [file.replaceAll('\\', '/'), readFileSync(resolve(components, file), 'utf8')]);

describe('contrast (WCAG AA)', () => {
  it('follows the same colours by system preference as by choice', () => {
    expect(tokensAfter(':root')).toMatchObject(THEMES.light);
    expect(tokensAfter(':root', css.indexOf('@media'))).toEqual(THEMES.dark);
  });

  it.each(['light', 'dark'])('%s theme', (theme) => {
    const token = (name) => THEMES[theme][name];
    const failures = [];
    const check = (label, min, color, ground) => {
      const ratio = contrast(color, ground);
      if (!(ratio >= min)) failures.push(`${label}: ${ratio.toFixed(2)}`);
    };

    for (const name of GROUNDS) {
      const ground = token(name);
      const texts = ['ink', 'mute', 'accent-text', 'warning-text', 'danger-text'];
      for (const text of texts) check(`${text} on ${name}`, 4.5, token(text), ground);
      for (const part of ['accent', 'focus-ring', 'field-border']) {
        check(`${part} on ${name}`, 3, token(part), ground);
      }
    }
    // The selected categories in Settings.
    const chip = over(token('accent'), 0.15, token('bg'));
    check('accent-text on its tint', 4.5, token('accent-text'), chip);
    check('white on accent', 4.5, parse('#ffffff'), token('accent'));
    expect(failures).toEqual([]);
  });

  it('dims no text with opacity', () => {
    const dimmed = sources.flatMap(([file, source]) =>
      [...source.matchAll(/opacity:\s*([^,}\n]+)/g)]
        .map(([, expr]) => expr.trim())
        .filter((expr) => !/^disabled\s*\?\s*0?\.5\s*:\s*1$/.test(expr) && /0?\.\d+/.test(expr))
        .map((expr) => [file, expr])
    );
    expect(dimmed).toEqual([]);
  });

  it('outlines text boxes and draws placeholders in the checked colours', () => {
    const outlined = sources.filter(([, source]) => source.includes('--aparture-field-border'));
    expect(outlined.map(([file]) => file)).toEqual(
      expect.arrayContaining(['ui/Input.jsx', 'ui/Select.jsx', 'ui/TextArea.jsx'])
    );
    const globals = readFileSync(resolve(here, '../../styles/globals.css'), 'utf8');
    expect(globals).toMatch(/::placeholder {\s*color: var\(--aparture-mute\);/);
  });
});
