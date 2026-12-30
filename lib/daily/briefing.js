// The briefing as an object: its form, its fields, and the checks that need no
// model. The form is briefing.json of the skill's FORMAT.md, and the checks are
// those of `build` in its scripts/aparture.py, with one on arXiv ids added.

import { findCitedIds, findUnknownIds, normalizeArxivId } from '../arxiv/ids.js';
import {
  MIN_QUOTE_CHARS,
  quoteFinder,
  quoteLength,
  quotesIn,
  sourceNumbers,
  unsourced,
  withoutQuotes,
} from './sourceChecks.js';

export const text = { type: 'string' };
export const object = (properties) => ({
  type: 'object',
  required: Object.keys(properties),
  additionalProperties: false,
  properties,
});
export const list = (items) => ({ type: 'array', items });

/**
 * A reply in the form of its schema. Not every provider holds a model to it: a
 * missing text becomes empty, a missing list has no items, and items of another
 * kind go.
 */
export function fitSchema(schema, value) {
  if (schema.type === 'string') {
    return typeof value === 'number' ? String(value) : typeof value === 'string' ? value : '';
  }
  if (schema.type === 'array') {
    const items = Array.isArray(value) ? value : [];
    const isItem = (item) => (schema.items.type === 'object') === (typeof item === 'object');
    return items
      .filter((item) => item !== null && isItem(item))
      .map((item) => fitSchema(schema.items, item));
  }
  return Object.fromEntries(
    Object.entries(schema.properties).map(([key, part]) => [key, fitSchema(part, value?.[key])])
  );
}

/** The reply of the model that writes. */
export const BRIEFING_SCHEMA = object({
  headline: text,
  lede: text,
  themes: list(
    object({
      title: text,
      intro: text,
      papers: list(
        object({
          id: text,
          short: text,
          pitch: text,
          text,
          more: text,
          for_reader: text,
          because: text,
          figure: object({ id: text, caption: text }),
        })
      ),
    })
  ),
  also: list(object({ id: text, line: text })),
  missed: list(object({ id: text, reason: text })),
});

/** The reply of the model that corrects. */
export const CHANGES_SCHEMA = object({
  changes: list(object({ where: text, field: text, value: text })),
});

const LAYERS = ['short', 'pitch', 'text', 'more', 'for_reader'];

// JSON reads the start of \times, \frac, \beta and \rho as control characters
// when a model writes one backslash. Text has no other use for these.
const CONTROL = { '\t': '\\t', '\f': '\\f', '\b': '\\b', '\r': '\\r' };
// Within one paragraph, because two amounts of money are no formula.
const INLINE_MATH = /(?<![\\$])\$(?!\$)(?:(?!\n\n)[^$])+\$/g;
const mendTex = (value) =>
  value
    .replace(/[\t\f\b\r](?=[a-z])/g, (char) => CONTROL[char])
    .replace(/\r\n?/g, '\n')
    .replace(INLINE_MATH, (math) =>
      math.replace(/\n(?=(?:u|abla|[lg]?eq|e[g]?|ot(?:in)?|i|sim|mid)(?![a-z.]))/g, '\\n')
    );

const mendAll = (value) => {
  if (typeof value === 'string') return mendTex(value);
  if (Array.isArray(value)) return value.map(mendAll);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mendAll(item)]));
};

/** Mathematics, as the first group, or the mark of a figure with its id as the second. */
export const MARK = /(\$\$[\s\S]*?\$\$|\$[^$\n]+\$)|\[\[([\w.-]+)\]\]/g;

/** The text with the mark of `figure`, if it has one, in a paragraph of its own. */
function placeMarks(value, figure) {
  let isPlaced = false;
  const placed = value.replace(MARK, (mark, math, id) => {
    if (math) return math;
    if (id !== figure || isPlaced) return '';
    isPlaced = true;
    return `\n\n${mark}\n\n`;
  });
  return { value: placed.replace(/\n{3,}/g, '\n\n').trim(), isPlaced };
}

/**
 * @typedef {Object} Material  what the briefing is written from
 * @property {Map<string, object>} papers  every paper of the day, by id
 * @property {Map<string, object>} notes  the notes on the papers that were read
 * @property {Map<string, {text: string, figures: object[]}>} texts
 * @property {Map<string, string>} earlier  notes on earlier papers, by their ids
 * @property {string[]} remembered  the ids of every earlier paper that the reader
 *   was shown or reacted to
 */

/** A paper of a theme with its figure where the page can draw it, and its links to earlier papers. */
function settlePaper(paper, { texts, earlier }) {
  const figures = texts.get(paper.id)?.figures ?? [];
  const id = figures.some((figure) => figure.id === paper.figure?.id) ? paper.figure.id : null;
  const main = placeMarks(paper.text, id);
  const more = placeMarks(paper.more, main.isPlaced ? null : id);
  const isMissing = id && !main.isPlaced && !more.isPlaced;
  const settled = {
    ...paper,
    text: isMissing ? `${main.value}\n\n[[${id}]]` : main.value,
    more: more.value,
    because: paper.because?.trim() || null,
    figure: id ? { id, caption: paper.figure.caption } : null,
  };
  const told = LAYERS.map((field) => settled[field]).join('\n');
  return { ...settled, earlier: [...earlier.keys()].filter((other) => told.includes(other)) };
}

/** The briefing with every figure where the page can draw it. */
const settleTexts = (briefing, material) => ({
  ...briefing,
  headline: briefing.headline.trim(),
  lede: placeMarks(briefing.lede).value,
  themes: briefing.themes.map((theme) => ({
    title: theme.title.trim(),
    intro: placeMarks(theme.intro).value,
    papers: theme.papers.map((paper) => settlePaper(paper, material)),
  })),
});

/** The reply with every id as arXiv lists it, without "arXiv:", a version or an address. */
function withBareIds({ themes, also, missed, ...opening }) {
  const bare = (entries) => entries.map((entry) => ({ ...entry, id: normalizeArxivId(entry.id) }));
  return {
    ...opening,
    themes: themes.map((theme) => ({ ...theme, papers: bare(theme.papers) })),
    also: bare(also),
    missed: bare(missed),
  };
}

const KIND_MARK = /\[!(?:note|opinion)\]\s*/g;

/** A text whose marks each open a paragraph with words in it. The others go. */
const settleMarks = (text) =>
  text
    .split(/(\n\s*\n)/)
    .map((part) => {
      const [mark = ''] = part.match(/^\s*\[!(?:note|opinion)\]\s*/) ?? [];
      const rest = part.slice(mark.length).replace(KIND_MARK, '');
      return /\S/.test(rest) ? mark + rest : rest;
    })
    .join('')
    .trim();

/** The marks of side notes and opinions stay in `text` and `more`, and leave every other field. */
function marksInPlace(holder) {
  const clean = (value, field) => {
    if (typeof value === 'string' && value.includes('[!'))
      return ['text', 'more'].includes(field) ? settleMarks(value) : value.replace(KIND_MARK, '');
    if (Array.isArray(value)) return value.map((item) => clean(item, field));
    return value && typeof value === 'object' ? marksInPlace(value) : value;
  };
  return Object.fromEntries(
    Object.entries(holder).map(([field, value]) => [field, clean(value, field)])
  );
}

/**
 * Settles by code what needs no judgment: unknown and repeated papers go,
 * papers without notes leave the themes, and figures stand where they can be drawn.
 *
 * @param {Object} reply  a reply in the form of BRIEFING_SCHEMA
 * @param {Material} material
 */
export function tidyBriefing(reply, material) {
  const { papers, notes } = material;
  const briefing = marksInPlace(withBareIds(mendAll(reply)));
  const seen = new Set();
  const isNew = ({ id }) => papers.has(id) && !seen.has(id) && Boolean(seen.add(id));
  const unread = [];

  const themes = briefing.themes
    .map((theme) => ({
      ...theme,
      papers: theme.papers.filter(isNew).filter((paper) => {
        if (!notes.has(paper.id)) unread.push({ id: paper.id, line: paper.pitch });
        return notes.has(paper.id);
      }),
    }))
    .filter((theme) => theme.papers.length > 0);
  const also = [...unread, ...briefing.also.filter(isNew)].filter(({ line }) => line.trim());
  const missed = briefing.missed.filter(isNew).filter(({ reason }) => reason.trim());
  return settleTexts({ ...briefing, themes, also, missed }, material);
}

/** A link to a paper, by its number, for a text of the page. */
export const link = (id) => `[${id}](${id})`;

/** The papers of a briefing's themes, in the order of the page. */
export const explained = (briefing) => briefing.themes.flatMap((theme) => theme.papers);

/** Every field that a reader sees, as `{ where, field, value }`. */
export function fieldsOf(briefing) {
  const all = (where, holder, fields) =>
    fields.map((field) => ({ where, field, value: holder[field] ?? '' }));
  return [
    ...all('opening', briefing, ['headline', 'lede']),
    ...briefing.themes.flatMap((theme, i) => [
      ...all(`theme ${i + 1}`, theme, ['title', 'intro']),
      ...theme.papers.flatMap((paper) => [
        ...all(paper.id, paper, [...LAYERS, 'because']),
        ...all(paper.id, paper.figure ?? {}, ['caption']),
      ]),
    ]),
    ...briefing.also.flatMap((entry) => all(entry.id, entry, ['line'])),
    ...briefing.missed.flatMap((entry) => all(entry.id, entry, ['reason'])),
  ];
}

/** The place that a model means by `where`, in the words of `fieldsOf`. */
export function placeOf(where, briefing) {
  const said = where.trim();
  if (/^(the )?(opening|headline|lede)\b/i.test(said)) return 'opening';
  const number = said.match(/^themes?\W*(\d+)/i)?.[1];
  if (number) return `theme ${number}`;
  const theme = briefing.themes.findIndex(({ title }) => title === said);
  if (theme !== -1) return `theme ${theme + 1}`;
  return findCitedIds(said)[0]?.id ?? normalizeArxivId(said);
}

/**
 * The briefing with some fields replaced. Changes to unknown places are left out.
 *
 * @param {Object} briefing
 * @param {{where: string, field: string, value: string}[]} changes
 * @param {Material} material
 */
export function withChanges(briefing, changes, material) {
  const known = new Set(fieldsOf(briefing).map(({ where, field }) => `${where} ${field}`));
  const wanted = new Map(
    changes
      .map((change) => ({ ...change, where: placeOf(change.where, briefing) }))
      .filter(({ where, field }) => known.has(`${where} ${field}`))
      .map(({ where, field, value }) => [`${where} ${field}`, mendTex(value)])
  );
  const change = (where, holder) =>
    Object.fromEntries(
      Object.entries(holder).map(([field, value]) => [
        field,
        wanted.get(`${where} ${field}`) ?? value,
      ])
    );
  const { themes, also, missed, ...opening } = briefing;
  const changed = {
    ...change('opening', opening),
    themes: themes.map((theme, i) => ({
      ...change(`theme ${i + 1}`, theme),
      papers: theme.papers.map((paper) => ({
        ...change(paper.id, paper),
        figure: paper.figure && change(paper.id, paper.figure),
      })),
    })),
    also: also.map((entry) => change(entry.id, entry)),
    missed: missed.map((entry) => change(entry.id, entry)),
  };
  return settleTexts(marksInPlace(changed), material);
}

/** The fields that cannot be empty. */
export const REQUIRED = new Set([
  'headline',
  'lede',
  'title',
  'intro',
  'short',
  'pitch',
  'text',
  'line',
  'reason',
]);

/**
 * `briefing => problems`, each `{ where, field, what, quotes? }`: a field that is
 * empty, a number or an id without a source, or a quote that is not in its paper.
 *
 * @param {Material} material
 */
export function createChecker({ papers, notes, texts, earlier, remembered }) {
  const once = (make) => {
    const made = new Map();
    return (id) => made.get(id) ?? made.set(id, make(id)).get(id);
  };
  const abstractOf = (id) => `${papers.get(id).title}\n${papers.get(id).abstract ?? ''}`;
  const finderFor = once((id) => quoteFinder(texts.get(id).text));
  const numbersOf = once((id) =>
    sourceNumbers(abstractOf(id), notes.get(id)?.text ?? '', texts.get(id)?.text ?? '')
  );
  const earlierNumbers = once((id) => sourceNumbers(earlier.get(id)));
  const allIds = new Set([...papers.keys(), ...earlier.keys(), ...remembered]);
  const allText = [
    ...[...papers.keys()].map(abstractOf),
    ...[...notes.values()].map((note) => note.text),
    ...earlier.values(),
  ].join('\n');

  return (briefing) => {
    const main = new Map(explained(briefing).map((paper) => [paper.id, paper]));
    const listed = [...main.keys(), ...[...briefing.also, ...briefing.missed].map(({ id }) => id)];
    const shared = sourceNumbers(
      ...[...notes.values()].map((note) => note.text),
      ...listed.map(abstractOf),
      ...[...main.values()].flatMap((paper) => paper.earlier.map((id) => earlier.get(id))),
      `${papers.size} screened, ${notes.size} read`
    );
    const numbersFor = (where) => {
      if (!papers.has(where)) return shared;
      const past = main.get(where)?.earlier ?? [];
      return new Set([numbersOf(where), ...past.map(earlierNumbers)].flatMap((set) => [...set]));
    };

    return fieldsOf(briefing).flatMap(({ where, field, value }) => {
      const problems = [];
      const add = (what, more) => problems.push({ where, field, what, ...more });
      if (!value.trim()) return REQUIRED.has(field) ? [{ where, field, what: 'it is empty' }] : [];
      const numbers = unsourced(value, numbersFor(where));
      if (numbers.length > 0) add(`numbers that are not in its sources: ${numbers.join(', ')}`);
      const ids = findUnknownIds(value, allIds, allText).map(({ id }) => id);
      if (ids.length > 0) add(`it names papers that are not in the material: ${ids.join(', ')}`);
      const quotes = quotesIn(value).filter(
        (quote) =>
          !main.has(where) || quoteLength(quote) < MIN_QUOTE_CHARS || !finderFor(where)(quote)
      );
      if (quotes.length > 0) {
        add(`a quote that is not in the paper: "${quotes[0].slice(0, 80)}"`, { quotes });
      }
      return problems;
    });
  };
}

/**
 * Settles the problems that corrections left. An invented quote is taken out, and
 * the page names the rest, with a field that held nothing else.
 *
 * @returns {{briefing: Object, gaps: string[]}}
 */
export function settleProblems(briefing, problems, material) {
  const isQuote = ({ quotes }) => Boolean(quotes);
  const values = new Map(
    fieldsOf(briefing).map(({ where, field, value }) => [`${where} ${field}`, value])
  );
  const changes = problems.filter(isQuote).map(({ where, field, quotes }) => ({
    where,
    field,
    value: withoutQuotes(values.get(`${where} ${field}`), quotes),
  }));
  const emptied = changes
    .filter(({ field, value }) => !value && REQUIRED.has(field))
    .map(({ where }) => ({ where, what: 'one of its texts held only an invented quote' }));
  const nameOf = (where) => {
    if (material.papers.has(where)) return link(where);
    return /^(opening|theme \d+)$/.test(where) ? `the ${where}` : 'the page';
  };
  return {
    briefing: withChanges(briefing, changes, material),
    gaps: [...problems.filter((problem) => !isQuote(problem)), ...emptied].map(
      ({ where, what }) => `A check of ${nameOf(where)} failed: ${what.replace(/\.$/, '')}.`
    ),
  };
}
