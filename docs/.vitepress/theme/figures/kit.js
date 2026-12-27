// Small helpers for the documentation's figures. A figure is a function that
// returns an SVG string. Its colors and type come from classes in figures.css,
// so one drawing serves the light and the dark theme.

const escape = (text) =>
  String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const n = (value) => Math.round(value * 100) / 100;

export const text = (x, y, content, classes = '', extra = '') =>
  `<text x="${n(x)}" y="${n(y)}" class="${classes}"${extra}>${escape(content)}</text>`;

/** Several lines of text, one below the other. */
export const lines = (x, y, rows, classes = '', gap = 17) =>
  rows.map((row, i) => text(x, y + i * gap, row, classes)).join('');

/** Words in rows of at most `most` characters. */
export const wrap = (words, most) =>
  words.split(' ').reduce((rows, word) => {
    const last = rows.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= most) {
      return [...rows.slice(0, -1), `${last} ${word}`];
    }
    return [...rows, word];
  }, []);

export const rect = (x, y, width, height, classes, radius = 0) =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" rx="${radius}" class="${classes}"/>`;

export const line = (x1, y1, x2, y2, classes) =>
  `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" class="${classes}"/>`;

export const circle = (cx, cy, r, classes) =>
  `<circle cx="${n(cx)}" cy="${n(cy)}" r="${r}" class="${classes}"/>`;

export const path = (d, classes) => `<path d="${d}" class="${classes}"/>`;

/** A box with a title and a few lines. The reader's own box has a red edge. */
export const box = (x, y, width, height, [title, body], isMain) =>
  rect(x, y, width, height, isMain ? 'box box-you' : 'box', 6) +
  text(x + 14, y + 25, title, 'serif h ink') +
  lines(x + 14, y + 46, body, 's mute', 16);

/** A line along `points` with an arrowhead at its end. */
export function arrow(points, classes = 'arrow') {
  const [[x0, y0], [x1, y1]] = points.slice(-2);
  const length = Math.hypot(x1 - x0, y1 - y0);
  const [ux, uy] = [(x1 - x0) / length, (y1 - y0) / length];
  const back = (side) => `${n(x1 - 7 * ux - side * 4 * uy)} ${n(y1 - 7 * uy + side * 4 * ux)}`;
  const shaft = [...points.slice(0, -1), [x1 - 5 * ux, y1 - 5 * uy]];
  const d = shaft.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join('');
  return path(d, classes) + path(`M${n(x1)} ${n(y1)}L${back(1)}L${back(-1)}Z`, `${classes}-head`);
}

export const svg = (width, height, content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(width)} ${n(height)}" width="${n(width)}" height="${n(height)}" class="fig-svg" aria-hidden="true">${content}</svg>`;
