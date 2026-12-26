// The marks a script may hold, and what the voice and the reader get for them.

// A paper is marked with [[arXiv ID]]. The voices skip the mark, and the
// transcript shows it as a link.
export const PAPER_MARK = /\[\[([^\]]+)\]\]/g;

// Sounds that Google's voices perform, each with ElevenLabs' tag for it, and the
// other host's short reaction between bars, as in "they fixed the truth |okay|
// and ran it again".
const SOUND_TAGS = {
  '<short pause>': '[short pause]',
  '<long pause>': '[long pause]',
  '<laugh>': '[laughs]',
  '<chuckle>': '[chuckles]',
  '<sigh>': '[sighs]',
};
const SOUND = new RegExp(Object.keys(SOUND_TAGS).join('|'), 'g');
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

// Everything between bars, so that a reaction with a sound in it goes too.
const BARS = /\|[^|]*\|/g;

/** The same for a voice that can't perform sounds or the other host's reactions. */
export const toPlainSpokenText = (text) =>
  toSpokenText(
    wordsOf(text.replace(BARS, ' '))
      .replace(/,(?=[,.;:?!])/g, '')
      .replace(/^(?:[,;:?!\s]|\.(?!\d))+/, '')
  );

/** The same for ElevenLabs, which performs sounds but not reactions. */
export const toTaggedSpokenText = (text) =>
  toPlainSpokenText(text.replace(SOUND, (sound) => ` ${SOUND_TAGS[sound]} `));

/** What a reader or the claims audit sees for one turn. */
export const toReadableText = (text) => wordsOf(text).replace(PAPER_MARK, (_, id) => `arXiv:${id}`);
