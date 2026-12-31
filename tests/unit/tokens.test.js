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
  // Without it, the browser draws checkboxes, menus and scrollbars light in the dark theme.
  it('sets the color scheme of each block', () => {
    const schemes = [...css.matchAll(/color-scheme: (\w+);/g)].map(([, scheme]) => scheme);
    expect(schemes).toEqual(['light', 'dark', 'light', 'dark']);
  });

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

const colorsOf = (block) =>
  Object.fromEntries(
    [...block.matchAll(/--(?:aparture-)?([\w-]+): (#\w{6});/g)].map(([, name, hex]) => [
      name,
      parse(hex),
    ])
  );
const tokensAfter = (selector, from = 0) => {
  const block = css.slice(css.indexOf(`${selector} {`, from)).split('}')[0];
  return colorsOf(block);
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
      [...source.matchAll(/opacity:\s*([^,}]+)/g)]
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

// The app shows the skill's page of a briefing in a frame, so a color that differs would show.
describe('the page of a briefing', () => {
  const page = readFileSync(
    resolve(here, '../../.claude/skills/aparture/page/template.html'),
    'utf8'
  );
  const SAME = {
    bg: 'bg',
    surface: 'surface',
    ink: 'ink',
    mute: 'mute',
    line: 'hairline',
    field: 'field-border',
    accent: 'accent-text',
    fill: 'accent',
  };
  const blockAfter = (start) => page.slice(page.indexOf(start)).split('}')[0];
  const light = colorsOf(blockAfter(':root {'));
  const dark = colorsOf(blockAfter(":root[data-theme='dark']"));

  it('has the colors of the app in both themes', () => {
    expect(colorsOf(blockAfter('@media (prefers-color-scheme: dark)'))).toEqual(dark);
    for (const [theme, colors] of Object.entries({ light, dark })) {
      for (const [name, token] of Object.entries(SAME)) {
        expect(colors[name], `${name} in ${theme}`).toEqual(THEMES[theme][token]);
      }
    }
  });

  it('has the typefaces of the app', () => {
    for (const [name, face] of [
      ['sans', 'Inter'],
      ['serif', 'Source Serif 4'],
    ]) {
      expect(page).toMatch(new RegExp(`--${name}: '?${face}'?,`));
      expect(css).toMatch(
        new RegExp(`--aparture-font-${name}: var\\(--font-${name}, '${face}'\\)`)
      );
    }
  });

  it('has controls of the same height, and fields that do not make a phone zoom', () => {
    const tokenOf = (name) => css.match(new RegExp(`--aparture-${name}: (\\d+)px;`))[1];
    expect(page).toContain(`.act { min-height: ${tokenOf('target')}px;`);
    expect(page).toContain(`font-size: max(${tokenOf('text-field')}px, 1rem)`);
    expect(Number(tokenOf('target'))).toBeGreaterThanOrEqual(44);
    expect(Number(tokenOf('text-field'))).toBeGreaterThanOrEqual(16);
  });

  // The colors for data are too pale for words, so a label gets the readable shade of its line.
  it.each([1, 2, 3])('draws a label in color %i of a figure in its shade for words', (n) => {
    expect(page).toContain(`.viz svg text[fill='var(--c${n})'] { fill: var(--h${n}i); }`);
    for (const colors of [light, dark]) {
      for (const ground of [colors.bg, colors.surface]) {
        expect(contrast(colors[`h${n}i`], ground)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each(Object.entries({ light, dark }))('keeps its contrast in the %s theme', (_, colors) => {
    const white = parse('#ffffff');
    for (const ground of [colors.bg, colors.surface]) {
      for (const text of ['ink', 'mute', 'accent']) {
        expect(contrast(colors[text], ground), text).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(colors.field, ground)).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(white, colors.fill)).toBeGreaterThanOrEqual(4.5);
    for (const n of [1, 2, 3, 4, 5]) {
      expect(contrast(white, colors[`h${n}`])).toBeGreaterThanOrEqual(4.5);
      const tint = over(colors[`h${n}`], 0.09, colors.bg);
      expect(contrast(colors[`h${n}i`], tint)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
