// How long the page and its texts may be, from the skill's rules/lengths.json.
// The skill's scripts/review.py measures in the same way.

import settings from '../../.claude/skills/aparture/rules/lengths.json' with { type: 'json' };
import { explained, fieldsOf } from './briefing.js';

const { briefText, fullEntries, minutes, words: LIMITS, wordsPerMinute } = settings;

const words = (text) => (text ?? '').split(/\s+/).filter(Boolean).length;

/** Words of a text. A formula is one word, and figure marks and link addresses are none. */
export const wordCount = (text) =>
  words(
    (text ?? '').replace(/\[\[.*?\]\]|\]\(.*?\)/g, ' ').replace(/\$\$[^$]+\$\$|\$[^$]+\$/g, ' x ')
  );

/** Words of the open part of the page, as its first lines count them. */
export function pageWords({ lede, themes, also }) {
  const entries = themes.flatMap(({ papers }) => papers);
  const open = [
    lede,
    ...themes.map(({ intro }) => intro),
    ...entries.flatMap(({ pitch, text, for_reader }) => [pitch, text, for_reader]),
    ...also.map(({ line }) => line),
  ];
  return open.reduce((sum, text) => sum + words(text), 0);
}

/** The words that the open part has over the minutes for it, or 0. The page rounds its minutes. */
export function wordsOver(briefing, pageMinutes) {
  const over = pageWords(briefing) - (pageMinutes || minutes) * wordsPerMinute;
  return over >= wordsPerMinute / 2 ? over : 0;
}

/** The texts over their length, and the full entries over their number, as `{ where, field, what }`. */
export function tooLong(briefing) {
  const papers = explained(briefing);
  const lengths = new Map(papers.map(({ id, text }) => [id, wordCount(text)]));
  const full = [...lengths].filter(([, count]) => count > briefText).map(([id]) => id);
  const limitOf = ({ where, field }) => {
    if (field === 'text' && where === papers[0]?.id) return LIMITS.firstText;
    if (field === 'more' && lengths.has(where) && !full.includes(where)) return LIMITS.briefMore;
    return LIMITS[field];
  };
  const long = fieldsOf(briefing).flatMap((entry) => {
    const [count, limit] = [wordCount(entry.value), limitOf(entry)];
    const what = `it has ${count} words, and the limit is ${limit}`;
    return count > limit ? [{ where: entry.where, field: entry.field, what }] : [];
  });
  // The papers of the page's end lose their full entry first.
  const spare = full.slice(fullEntries).map((where) => ({
    where,
    field: 'text',
    what: `the page has more than ${fullEntries} full entries, so shorten this one to ${briefText} words`,
  }));
  return [...long, ...spare];
}
