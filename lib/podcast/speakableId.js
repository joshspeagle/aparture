// The marks a script may hold, and what the voice and the reader get for them.

// A paper is marked with [[arXiv ID]] and code turns the mark into words. An
// ID a listener writes down has to be exact, and speech models read
// "2612.27730" as a decimal number.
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

const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TEENS = [
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

const digitWords = (s) => [...s].map((d) => DIGITS[Number(d)]).join(' ');

// "07" -> "oh seven", "26" -> "twenty-six"
function pairWords(pair) {
  const [tens, ones] = [Number(pair[0]), Number(pair[1])];
  if (tens === 0) return `oh ${DIGITS[ones]}`;
  if (tens === 1) return TEENS[ones];
  return ones === 0 ? TENS[tens] : `${TENS[tens]}-${DIGITS[ones]}`;
}

/** "2612.27730" -> "twenty-six twelve, dot, two seven seven three zero" */
export function speakableId(arxivId) {
  const id = arxivId.replace(/v\d+$/, '');
  const modern = id.match(/^(\d{2})(\d{2})\.(\d{4,5})$/);
  if (modern) {
    return `${pairWords(modern[1])} ${pairWords(modern[2])}, dot, ${digitWords(modern[3])}`;
  }
  const legacy = id.match(/^([a-z-]+)(?:\.[A-Z]{2})?\/(\d{7})$/);
  if (legacy) return `${legacy[1].replace(/-/g, ' ')}, slash, ${digitWords(legacy[2])}`;
  return id;
}

/** What the voice model receives for one turn. */
export const toSpokenText = (text) =>
  text.replace(PAPER_MARK, (_, id) => `archive ${speakableId(id)}`);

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
