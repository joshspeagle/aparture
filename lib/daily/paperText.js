// arXiv's web version of a paper as plain text, with its figures. It keeps the
// tables, because the notes take numbers from them. The same rules are in
// `PaperText` of the skill's scripts/aparture.py, and
// tests/skill/test_app_checks.py compares the two. Needs a DOMParser
// (lib/headless/runtime.js).

const SKIP = new Set(['script', 'style', 'nav', 'header', 'footer', 'button', 'title']);
const BREAK = new Set(
  ['p', 'div', 'section', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'tr', 'figure'].concat('br')
);
const LEFT_OUT = /\bltx_(bibliography|note|page_footer)\b/;

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

const oneLine = (text) => text.trim().split(/\s+/).join(' ');

/**
 * @param {string} html
 * @returns {{text: string, mainWords: number,
 *   figures: {id: string, caption: string, src: string}[]}}
 *   mathematics is its TeX between dollar signs. `mainWords` counts the words
 *   before the appendix
 */
export function readPaperHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const parts = [];
  const figures = [];
  let mainParts = null;
  const open = []; // The figures around the current place, innermost last.

  const emit = (text) => {
    parts.push(text);
    const figure = open.at(-1);
    if (figure?.inCaption) figure.caption += text;
  };

  function visit(node) {
    if (node.nodeType === TEXT_NODE) return emit(node.data);
    if (node.nodeType !== ELEMENT_NODE) return;
    const tag = node.localName;
    if (tag === 'math') return emit(`$${node.getAttribute('alttext') ?? ''}$`);
    const kind = node.getAttribute('class') ?? '';
    if (SKIP.has(tag) || LEFT_OUT.test(kind)) return;
    if (/\bltx_appendix\b/.test(kind)) mainParts ??= parts.length;

    if (tag === 'td' || tag === 'th') parts.push(' ');
    if (tag === 'sup') parts.push('^');
    if (BREAK.has(tag)) parts.push('\n');
    const outer = open.at(-1);
    if (tag === 'figure') {
      open.push({ id: node.getAttribute('id') ?? '', caption: '', src: '', inCaption: false });
    } else if (tag === 'figcaption' && outer) {
      outer.inCaption = true;
    } else if ((tag === 'img' || tag === 'object') && outer && !outer.src) {
      // arXiv shows a photograph with <img src>, and a drawing in SVG with <object data>.
      outer.src = node.getAttribute(tag === 'img' ? 'src' : 'data') ?? '';
    }

    node.childNodes.forEach(visit);

    if (BREAK.has(tag)) parts.push('\n');
    if (tag === 'figcaption' && outer) outer.inCaption = false;
    if (tag === 'figure') {
      const { id, caption, src } = open.pop();
      if (outer && !outer.src) outer.src = src; // The first panel stands for the whole figure.
      if (src && caption.trim()) figures.push({ id, caption: oneLine(caption), src });
    }
  }
  visit(doc.body);

  const mainWords = parts
    .slice(0, mainParts ?? undefined)
    .join('')
    .split(/\s+/)
    .filter(Boolean);
  const lines = parts.join('').split('\n').map(oneLine);
  const text = lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text, mainWords: mainWords.length, figures };
}
