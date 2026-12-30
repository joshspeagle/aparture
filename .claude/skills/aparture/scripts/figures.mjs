// Draws the figures of a briefing without a browser, and finds the text that
// leaves their frame and the texts that overlap. usage: node figures.mjs visuals.html 320 660
//
// Each figure's script runs in a small stand-in for a page. It has the browser
// calls that a figure made by page/visuals.md needs. A slider is tried at both
// ends. The width of a text is an estimate on the low side, and a text whose
// size or place is not clear is left out. The output is JSON: `problems`,
// `overlaps`, and `unseen`, the figures that could not be drawn here. `aparture.py`
// starts this file without the right to read other files or to make code from texts.

import fs from 'node:fs';
import vm from 'node:vm';

// Widths of characters in ems, a little below those of a sans-serif font.
const NARROW = /[\sijlt.,:;'|!()[\]/f\u2019\u00b7-]/;
const WIDE = /[mwMW@%\u2014\u2192]/;
const charWidth = (c) =>
  NARROW.test(c) ? 0.26 : WIDE.test(c) ? 0.8 : /[A-Z]/.test(c) ? 0.62 : /\p{M}/u.test(c) ? 0 : 0.52;
const textWidth = (text, size) => size * [...text].reduce((sum, c) => sum + charWidth(c), 0);
const TOLERANCE = 2;
// The part of a line that a letter covers above and below its baseline, in ems.
const ABOVE = 0.7;
const BELOW = 0.15;

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  nbsp: ' ',
  minus: '\u2212',
  times: '\u00d7',
};
const plain = (html) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&#(x?)([\da-f]+);/gi, (m, hex, n) => String.fromCodePoint(parseInt(n, hex ? 16 : 10)))
    .replace(/&(\w+);/g, (m, name) => ENTITIES[name] ?? 'x')
    .trim();
const readAttributes = (tag) =>
  Object.fromEntries(
    [...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)].map(
      ([, name, a, b, c]) => [name, a ?? b ?? c]
    )
  );

// Styles that change where a text stands. A figure that sets one with CSS or a script is not measured.
const PLACING =
  /text-anchor|textAnchor|font(-?[sS]ize)?\s*:|^font(Size)?$|transform|display|visibility/;
let isStyled = false;
const watchedStyle = () =>
  new Proxy(
    { setProperty: (name) => (isStyled ||= PLACING.test(name)) },
    {
      set(style, name, value) {
        isStyled ||= PLACING.test(String(name));
        style[name] = value;
        return true;
      },
    }
  );

/** An element that keeps what a script writes into it. */
class Element {
  constructor(tag, attributes, width) {
    this.tagName = tag;
    this.attributes = attributes;
    this.children = [];
    this.listeners = {};
    this.html = '';
    this.isChanged = false;
    this.style = watchedStyle();
    this.dataset = {};
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
    this.clientWidth = this.offsetWidth = width;
    this.clientHeight = this.offsetHeight = Number(attributes.height) || 200;
    this.value = attributes.value ?? '';
    this.checked = 'checked' in attributes;
  }
  get valueAsNumber() {
    return Number(this.value);
  }
  get innerHTML() {
    return this.html + this.children.map((child) => child.outerHTML).join('');
  }
  set innerHTML(html) {
    this.isChanged = true;
    this.html = String(html);
    this.children = [];
  }
  get textContent() {
    return plain(this.innerHTML);
  }
  set textContent(text) {
    this.innerHTML = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  }
  get outerHTML() {
    const list = Object.entries(this.attributes).map(([name, value]) => ` ${name}="${value}"`);
    return `<${this.tagName}${list.join('')}>${this.innerHTML}</${this.tagName}>`;
  }
  setAttribute(name, value) {
    this.isChanged = true;
    this.attributes[name] = String(value);
  }
  setAttributeNS(space, name, value) {
    this.setAttribute(name, value);
  }
  getAttribute(name) {
    return this.attributes[name] ?? null;
  }
  removeAttribute(name) {
    delete this.attributes[name];
  }
  append(...items) {
    this.isChanged = true;
    for (const item of items) {
      this.children.push(item instanceof Element ? item : { outerHTML: String(item) });
    }
  }
  appendChild(item) {
    this.append(item);
    return item;
  }
  replaceChildren(...items) {
    this.innerHTML = '';
    this.append(...items);
  }
  insertAdjacentHTML(place, html) {
    this.isChanged = true;
    this.html = place === 'afterbegin' ? html + this.html : this.html + html;
  }
  getBoundingClientRect() {
    const { clientWidth: width, clientHeight: height } = this;
    return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height };
  }
  addEventListener(kind, act) {
    (this.listeners[kind] ??= []).push(act);
  }
  fire(kind) {
    const event = { type: kind, target: this, currentTarget: this, preventDefault() {} };
    for (const act of this.listeners[kind] ?? []) act.call(this, event);
    this[`on${kind}`]?.(event);
  }
}

const TAG = /<(\/?)([\w:-]+)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;

/** The figures of the file: the id of each, and its part of the file. */
function figuresIn(html) {
  const starts = [...html.matchAll(TAG)]
    .map(({ 3: list, index }) => ({ id: readAttributes(list).id, index }))
    .filter(({ id }) => /^v-[\w.-]+$/.test(id ?? ''));
  // An id inside a figure starts with the figure's id, so it opens no figure of its own.
  const outer = starts.filter(
    ({ id }, i) => !starts.slice(0, i).some((before) => id.startsWith(`${before.id}-`))
  );
  return outer.map(({ id, index }, i) => ({ id, html: html.slice(index, outer[i + 1]?.index) }));
}

/** The elements of a figure that its script can look up, and the drawings, each with its content. */
function elementsOf(html, width) {
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const elements = [];
  let end = 0; // Of the drawing that the loop is in.
  for (const { 0: tag, 1: isEnd, 2: name, 3: list, index } of markup.matchAll(TAG)) {
    if (isEnd) continue;
    const attributes = readAttributes(list);
    const isDrawing = name === 'svg' && index >= end;
    if (!attributes.id && !isDrawing) continue;
    const element = new Element(name, attributes, width);
    element.isInside = index < end;
    if (isDrawing) {
      end = markup.indexOf('</svg>', index);
      element.html = markup.slice(index + tag.length, end);
    }
    elements.push(element);
  }
  return elements;
}

/** The figure's drawings at one width, after its script and with each slider at both ends. */
function draw(figure, width) {
  const styles = [...figure.html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)];
  isStyled = styles.some(([, css]) => PLACING.test(css));
  const elements = elementsOf(figure.html, width);
  const byId = (id) => elements.find(({ attributes }) => attributes.id === id) ?? null;
  const waiting = [];
  const later = (act) => waiting.push(act);
  const listen = (kind, act) => /^(load|DOMContentLoaded)$/.test(kind) && later(act);
  // What a script puts off runs a few times, because an animation never ends.
  const catchUp = () => {
    for (let round = 0; round < 3; round++) for (const act of waiting.splice(0)) act?.(round * 16);
    waiting.length = 0;
  };
  const document = {
    documentElement: new Element('html', {}, width),
    body: new Element('body', {}, width),
    getElementById: byId,
    querySelector: (selector) => byId(selector.match(/^#([\w.-]+)$/)?.[1]),
    createElement: (name) => new Element(name, {}, width),
    createElementNS: (space, name) => new Element(name, {}, width),
    createTextNode: (text) => ({ outerHTML: String(text).replace(/</g, '&lt;') }),
    addEventListener: listen,
  };
  const observer = class {
    constructor(act) {
      this.act = act;
    }
    observe(target) {
      const contentRect = target.getBoundingClientRect();
      later(() => this.act([{ target, contentRect, isIntersecting: true }], this));
    }
    unobserve() {}
    disconnect() {}
  };
  const context = vm.createContext(
    {
      document,
      console: { log() {}, warn() {}, error() {} },
      ResizeObserver: observer,
      IntersectionObserver: observer,
      requestAnimationFrame: later,
      cancelAnimationFrame() {},
      setTimeout: later,
      clearTimeout() {},
      getComputedStyle: () => ({ getPropertyValue: () => '#000' }),
      matchMedia: () => ({ matches: false, addEventListener() {} }),
      addEventListener: listen,
      innerWidth: width + 40,
      devicePixelRatio: 1,
    },
    { codeGeneration: { strings: false, wasm: false } }
  );
  context.window = context.self = context;
  for (const [, code] of figure.html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    vm.runInContext(code, context, { timeout: 5000 });
  }
  const shown = () => {
    catchUp();
    if (elements.some(({ isInside, isChanged }) => isInside && isChanged)) {
      throw new Error('its script changes a part of a drawing');
    }
    if (isStyled) throw new Error('its styles place the text');
    return elements.flatMap((element) =>
      element.tagName === 'svg'
        ? element.outerHTML
        : (element.innerHTML.match(/<svg\b[\s\S]*?<\/svg>/g) ?? [])
    );
  };
  const drawings = shown();
  if (!drawings.some((svg) => /<\w/.test(svg.slice(1))))
    throw new Error('it has no drawing in SVG');
  for (const slider of elements) {
    if (slider.attributes.type !== 'range') continue;
    const start = slider.value;
    for (const end of [slider.attributes.min ?? '0', slider.attributes.max ?? '100', start]) {
      slider.value = end;
      slider.fire('input');
      slider.fire('change');
      drawings.push(...shown());
    }
  }
  return drawings;
}

const UNDRAWN = new Set([
  'defs',
  'symbol',
  'clipPath',
  'mask',
  'marker',
  'pattern',
  'title',
  'desc',
]);
/** What an element passes on to the text in it. `isClear` turns false when the place or the size is not known. */
function inherited(above, tag, attributes) {
  const style = Object.fromEntries(
    (attributes.style ?? '').split(';').map((part) => part.split(':').map((side) => side.trim()))
  );
  const own = (name) => style[name] ?? attributes[name];
  const size = own('font-size') ?? String(above.size);
  const [, moved, lowered, rest] =
    (style.transform ?? attributes.transform ?? '').match(
      /^\s*(?:translate\(\s*(-?[\d.]+)(?:px)?(?:[\s,]+(-?[\d.]+)(?:px)?)?\s*\))?([\s\S]*)$/
    ) ?? [];
  const isHidden =
    own('display') === 'none' || own('visibility') === 'hidden' || own('opacity') === '0';
  return {
    size: parseFloat(size),
    anchor: own('text-anchor') ?? above.anchor,
    left: above.left + Number(moved ?? 0),
    top: above.top + Number(lowered ?? 0),
    // The height of a text is known when it stands on its baseline.
    isOnBaseline:
      above.isOnBaseline && /^(auto|alphabetic)$/.test(own('dominant-baseline') ?? 'auto'),
    isClear:
      above.isClear && /^[\d.]+(px)?$/.test(size) && !rest.trim() && !isHidden && !UNDRAWN.has(tag),
  };
}

/** The texts of one SVG drawing: `cut` start before its frame or end behind it, and `boxes` say where each stands. */
function placeTexts(svg, width) {
  const [{ 0: root, 3: ownList }] = svg.matchAll(TAG);
  const own = readAttributes(ownList);
  const box = own.viewBox
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  const ownWidth = /^[\d.]+(px)?$/.test(own.width ?? '')
    ? Math.min(parseFloat(own.width), width)
    : width;
  const [left, frame] = box?.length === 4 ? [box[0], box[2]] : [0, ownWidth];
  const distance = (value, whole = frame) =>
    /^-?[\d.]+(px)?$/.test(value)
      ? parseFloat(value)
      : /^-?[\d.]+%$/.test(value)
        ? (parseFloat(value) / 100) * whole
        : NaN;
  const cut = [];
  const boxes = [];
  const open = [
    inherited({ size: 16, left: 0, top: 0, isClear: true, isOnBaseline: true }, 'svg', own),
  ];
  const inside = svg.slice(root.length);
  for (const { 0: whole, 1: isEnd, 2: tag, 3: list, index } of inside.matchAll(TAG)) {
    if (isEnd) {
      open.pop();
      continue;
    }
    const attributes = readAttributes(list);
    const now = inherited(open.at(-1) ?? { isClear: false }, tag, attributes);
    if (tag === 'svg') now.isClear = false; // A drawing in a drawing has a frame of its own.
    if (!list.endsWith('/')) open.push(now);
    if (tag !== 'text' || !now.isClear) continue;
    const body = inside.slice(index + whole.length, inside.indexOf('</text>', index));
    if (/<(tspan|textPath)[^>]*\s(x|dx|href|style|font-size)=/.test(body)) continue;
    const words = plain(body);
    const length = textWidth(words, now.size);
    const x = now.left + distance(attributes.x ?? '0') + distance(attributes.dx ?? '0');
    const start = x - ({ middle: length / 2, end: length }[now.anchor] ?? 0);
    if (start < left - TOLERANCE || start + length > left + frame + TOLERANCE) cut.push(words);
    // The height of the frame is not known, so a percentage of it gives NaN.
    const y = now.top + distance(attributes.y ?? '0', NaN) + distance(attributes.dy ?? '0', NaN);
    if (now.isOnBaseline && words && Number.isFinite(start + y)) {
      boxes.push({
        words,
        start,
        end: start + length,
        top: y - ABOVE * now.size,
        bottom: y + BELOW * now.size,
      });
    }
  }
  return { cut, boxes };
}

/** The pairs of texts that cover each other. The same words twice are a text with an outline. */
function overlapping(boxes) {
  const shared = (a, b, from, to) => Math.min(a[to], b[to]) - Math.max(a[from], b[from]);
  return boxes.flatMap((a, i) =>
    boxes
      .slice(i + 1)
      .filter(
        (b) =>
          a.words !== b.words &&
          shared(a, b, 'start', 'end') > TOLERANCE &&
          shared(a, b, 'top', 'bottom') > TOLERANCE
      )
      .map((b) => [a.words, b.words])
  );
}

const [file, ...widths] = process.argv.slice(2);
const problems = [];
const overlaps = [];
const unseen = [];
for (const figure of figuresIn(fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, ''))) {
  try {
    for (const width of widths.map(Number)) {
      const drawings = draw(figure, width).map((svg) => placeTexts(svg, width));
      const cut = new Set(drawings.flatMap((drawing) => drawing.cut));
      for (const words of cut) problems.push({ id: figure.id, width, words });
      const pairs = drawings.flatMap(({ boxes }) => overlapping(boxes));
      // A slider draws a figure several times.
      for (const words of new Map(pairs.map((pair) => [pair.join('\n'), pair])).values()) {
        overlaps.push({ id: figure.id, width, words });
      }
    }
  } catch (error) {
    unseen.push({ id: figure.id, why: String(error?.message ?? error).split('\n')[0] });
  }
}
console.log(JSON.stringify({ problems, overlaps, unseen }));
