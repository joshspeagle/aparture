// The marks a script may hold, and what the voice and the reader get for them.

// A paper is marked with [[arXiv ID]]. The voices skip the mark, and the
// transcript shows it as a link.
export const PAPER_MARK = /\[\[([^\]]+)\]\]/g;

// Sounds that Google's voices perform, and the other host's short reaction
// between bars, as in "they fixed the truth |okay| and ran it again".
const SOUND = /<(?:short pause|long pause|laugh|chuckle|sigh)>/g;
const REACTION = /\|(?=[^|]*\p{L})([\p{L}'’ ,.?!…-]{1,30})\|/gu;

/** A turn's words: sounds taken out, reactions in parentheses. */
export const wordsOf = (text) =>
  text
    .replace(SOUND, ' ')
    .replace(REACTION, ' ($1) ')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[,;:?!]|\.(?!\d))/g, '') // but not in "of .5 dex"
    .trim();

const MARKS = String.raw`\[\[[^\]]+\]\](?:,?\s*\[\[[^\]]+\]\])*`;
const SILENT_MARKS = new RegExp(String.raw`\s*(?:\(\s*${MARKS}\s*\)|${MARKS})`, 'g');

/** What the voice model receives for one turn. */
export const toSpokenText = (text) =>
  text
    .replace(SILENT_MARKS, '')
    .replace(/,(?=,)/g, '')
    .trim();

/** What a reader or the claims audit sees for one turn. */
export const toReadableText = (text) => wordsOf(text).replace(PAPER_MARK, (_, id) => `arXiv:${id}`);
