// Whether a quote stands in a paper, and whether a number has a source. This is
// `contains` and `unsourced` of the skill's scripts/aparture.py. The two have to
// agree, and tests/skill/test_app_checks.py compares them.

const TEX_SYMBOLS = {
  pm: '±',
  times: '×',
  sim: '~',
  approx: '≈',
  leq: '≤',
  le: '≤',
  geq: '≥',
  ge: '≥',
};
const GREEK_NAMES =
  'alpha beta gamma delta epsilon zeta eta theta iota kappa lamda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega'.split(
    ' '
  );
// Unicode spells lambda without its b, so both sides leave \lambda as it is.
// 0x3b1 is a small alpha. The final sigma stands before the usual one.
const GREEK = Object.fromEntries(
  GREEK_NAMES.map((name, i) => [name, 0x3b1 + i + (i > 16 ? 1 : 0)])
);

// Letters and numbers, as Python's \w counts them, without the underscore.
const WORD = '\\p{L}\\p{N}';
const NOT_GREEK_LETTER = '(?:(?![\\u0370-\\u03ff\\p{Nd}])[\\p{L}\\p{N}])';
const TOKEN = new RegExp(
  `(?<![${WORD}_)\\]])-\\s*\\p{Nd}+(?:[.,]\\p{Nd}+)*|\\p{Nd}+(?:[.,]\\p{Nd}+)*|[\\u0370-\\u03ff]|` +
    `${NOT_GREEK_LETTER}+|[^${WORD}_\\s]|_`,
  'gu'
);

function texSymbol(command, name) {
  const code = GREEK[name.toLowerCase()];
  if (code) return String.fromCharCode(name === name.toLowerCase() ? code : code - 0x20);
  return TEX_SYMBOLS[name] ?? command;
}

/**
 * Text as numbers, words and symbols. A PDF, a web page and a copy differ in
 * quotation marks, dashes, spacing, simple TeX and hyphens inside words, so
 * those are unified. Numbers keep their signs, and exponents keep a "^".
 */
export function tokens(value) {
  const text = value
    .replace(/(?<=\p{Nd})\\,(?=\p{Nd}{3}(?!\p{Nd}))/gu, ' ') // 65\,536 in TeX is 65 536.
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g, '^$&')
    .replace(/\\([A-Za-z]+)/g, texSymbol)
    .normalize('NFKC')
    .replace(/[\u2018\u2019\u201a\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u2033]/g, '"')
    .replace(/\u223c/g, '~')
    .replace(/[\u00ad${}]/g, '')
    .replace(/\u2014/g, ' \u2014 ')
    .replace(/[\u2010-\u2013\u2212]/g, '-')
    .replace(/(?<=(?!\p{Nd})[\p{L}\p{N}])-\n?(?=(?!\p{Nd})[\p{L}\p{N}])/gu, '')
    .replace(/(?<![\p{L}\p{N}_.,^])\p{Nd}{1,3}(?: \p{Nd}{3})+(?!\p{Nd})/gu, (number) =>
      number.replaceAll(' ', '')
    );
  return (text.match(TOKEN) ?? []).map((token) => token.replace(/\s/g, ''));
}

const joined = (list) => `\n${list.join('\n')}\n`;

/** `quote => boolean`: whether its words and numbers stand in a row in `source`. */
export function quoteFinder(source) {
  const text = joined(tokens(source));
  return (quote) => {
    const wanted = tokens(quote);
    if (wanted.length === 0) return false;
    const row = joined(wanted);
    for (let at = text.indexOf(row); at !== -1; at = text.indexOf(row, at + 1)) {
      if (!text.slice(0, at + 1).endsWith('\n^\n')) return true; // Not the tail of an exponent.
    }
    return false;
  };
}

/** The length of a quote without its spaces, as the least length counts it. */
export const quoteLength = (quote) => tokens(quote).join('').length;

const QUOTE_BLOCK = /(?:^[ \t]*>.*(?:\n|$))+/gm;

/** The quoted passages of a text: runs of lines that start with ">". */
export const quotesIn = (text) =>
  (text.match(QUOTE_BLOCK) ?? []).map((block) => block.replace(/^[ \t]*> ?/gm, '').trim());

/** The least length of a quote. The skill's `build` asks for the same. */
export const MIN_QUOTE_CHARS = 40;

/** A text without the quoted passages in `quotes`. */
export const withoutQuotes = (text, quotes) =>
  text
    .replace(QUOTE_BLOCK, (block) => (quotes.includes(quotesIn(block)[0]) ? '\n' : block))
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const SCALES = { thousand: 3, million: 6, billion: 9, trillion: 12 };
const SHORT_SCALES = { k: 3, M: 6, B: 9 };
// Directly attached k/M/B suffixes (e.g. "1.2M", "50k"), excluding spaced units ("70 K")
// and TeX subscripts or multi-letter units ("50M_\odot", "50Mpc").
const SHORT_SCALE_VALUE = /(?<![\p{L}\p{N}_.,])(\d+(?:,\d{3})*(?:\.\d+)?)([kMB])(?![\p{L}_\\])/gu;
const SMALL_NUMBERS = (
  'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen ' +
  'sixteen seventeen eighteen nineteen twenty'
).split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
// A single digit counts as a result when one of these follows it.
const UNITS = new Set(
  (
    '% percent times × σ sigma point points solar dex mag mas km pc kpc Mpc yr Myr Gyr year years ' +
    'day days hours K GB'
  ).split(' ')
);
// Ways to write a unit, each with its power of ten, so that 0.47 Gyr is 470 Myr or 0.47 billion years.
const MEASURES = Object.fromEntries(
  Object.entries({
    yr: { yr: 0, year: 0, years: 0, kyr: 3, Myr: 6, Gyr: 9 },
    pc: { pc: 0, parsec: 0, parsecs: 0, kpc: 3, Mpc: 6, Gpc: 9 },
    eV: { eV: 0, keV: 3, MeV: 6, GeV: 9, TeV: 12 },
    Hz: { Hz: 0, kHz: 3, MHz: 6, GHz: 9 },
  }).flatMap(([unit, names]) => Object.entries(names).map(([name, power]) => [name, [unit, power]]))
);
// What stands between a number and its unit in TeX, such as "0.47\\,{\\rm Gyr}".
const SPACERS = new Set(['\\', ',', ';', 'rm', 'mathrm', 'text', '~']);
// Names such as GW231028, HD209458 or J2001-2903. In "SNR50" and "x12", the digits are a value.
const NAME = new RegExp(
  '(?<![\\p{L}\\p{N}_\\\\])(?:J\\p{Nd}{4,}[\\p{L}\\p{N}_.+\\-\\u2013\\u2212]*|' +
    '(?:(?!\\p{Nd})[\\p{L}\\p{N}]){2,}\\p{Nd}{4,}(?!\\p{Nd}*\\.\\p{Nd})[\\p{L}\\p{N}_+\\-\\u2013\\u2212]*)',
  'gu'
);
const MONTHS =
  'January|February|March|April|May|June|July|August|September|October|November|December';
// Year and month, then the paper, which has five digits from 2015 on. Before April
// 2007, numbers look like hep-th/9901001.
const PAPER_NUMBER =
  '(?<![\\w.])(?:(?:1[5-9]|[23]\\d)(?:0[1-9]|1[0-2])\\.\\d{5}|' +
  '(?:0[7-9]|1[0-4])(?:0[1-9]|1[0-2])\\.\\d{4}|[a-z-]+(?:\\.[A-Z]{2})?/\\d{7})(?:v\\d+)?(?!\\w)';
// Figure marks, link addresses, arXiv numbers and dates.
const NO_RESULT = new RegExp(
  `\\[\\[.*?\\]\\]|\\]\\(.*?\\)|${PAPER_NUMBER}|\\b(?:\\d{1,2} )?(?:${MONTHS})(?: \\d{1,2}\\b(?!,\\d))?(?:,? \\d{4}\\b)?` +
    '|\\b\\d{4}-\\d\\d-\\d\\d\\b',
  'g'
);
const NUMBER = /^\d+(\.\d+)?$/;

/** A number of a text: its digits, and the power of ten that a word or a unit gives it. */
const numberOf = (digits, power = 0) => ({ digits, power, value: Number(`${digits}e${power}`) });
const scaleOf = (scales, word) => (Object.hasOwn(scales, word) ? scales[word] : undefined);
const withoutSign = (token) => token.replace(/^-+/, '').replaceAll(',', '');

/** The number at `i` in its unit, as `{ unit, ...number }`, or null. "0.47 ± 0.05 Gyr" has one unit. */
function measured(digits, words, i) {
  let rest = words.slice(i + 1, i + 9).filter((word) => !SPACERS.has(word));
  if (rest[0] === '±' && NUMBER.test(rest[1] ?? '')) rest = rest.slice(2);
  const scale = scaleOf(SCALES, rest[0]);
  if (scale) rest = rest.slice(1);
  const [unit, power] = scaleOf(MEASURES, rest[0]) ?? [];
  return unit ? { unit, ...numberOf(digits, power + (scale ?? 0)) } : null;
}

/**
 * The numbers of a text that need a source: those of two digits or more, and
 * single digits with a unit. "1.2 million" is one number with two digits. Names
 * with digits do not count. `measure` is what `measured` says of the number.
 */
export function numbersIn(text) {
  const cleaned = text.replace(NO_RESULT, ' ').replace(NAME, ' ');
  const found = [];
  const withoutShort = cleaned.replace(SHORT_SCALE_VALUE, (_match, raw, suffix) => {
    found.push(numberOf(raw.replaceAll(',', ''), SHORT_SCALES[suffix]));
    return ' ';
  });
  const words = tokens(withoutShort);
  words.forEach((word, i) => {
    const digits = withoutSign(word);
    const after = words[i + 1] ?? '';
    const scale = scaleOf(SCALES, after);
    if (NUMBER.test(digits) && (digits.length > 1 || UNITS.has(after) || scale)) {
      found.push({ ...numberOf(digits, scale), measure: measured(digits, words, i) });
    }
  });
  return found;
}

/** The number word at `i`, or null. In "one hundred and twenty" and "twenty five", no word counts alone. */
function numberWord(words, i) {
  const [word, after] = [words[i], words[i + 1] ?? ''].map((w) => w.toLowerCase());
  const number = SMALL_NUMBERS.indexOf(word) + 1;
  if (!number) return null;
  let before = words.slice(Math.max(0, i - 2), i).map((w) => w.toLowerCase());
  if (before.at(-1) === 'and') before = before.slice(0, -1).filter((w) => !TENS.includes(w));
  const last = before.at(-1);
  const isDigit = SMALL_NUMBERS.slice(0, 9).includes(after);
  if (after === 'hundred' || (TENS.includes(word) && isDigit)) return null;
  if (last === 'hundred' || Object.hasOwn(SCALES, last ?? '')) return null;
  if (TENS.includes(last) && number < 10) return null;
  return String(number);
}

/**
 * Every number that the texts state, in each way a briefing could tell it.
 * "390M" and "1.2 × 10^6" also count as written out, "eleven" as 11, and a
 * fraction such as 0.873 also as 87.3 percent. A number with a unit is there once
 * more, as a text such as "470000000 yr".
 */
export function sourceNumbers(...texts) {
  const found = new Set();
  for (const text of texts) {
    for (const match of text.matchAll(SHORT_SCALE_VALUE)) {
      found.add(numberOf(match[1].replaceAll(',', ''), SHORT_SCALES[match[2]]).value);
    }
    const words = tokens(text);
    words.forEach((word, i) => {
      const written = numberWord(words, i);
      if (written) {
        found.add(numberOf(written, scaleOf(SCALES, (words[i + 1] ?? '').toLowerCase())).value);
        const inUnit = measured(written, words, i);
        if (inUnit) found.add(`${inUnit.value} ${inUnit.unit}`);
      }
      const digits = withoutSign(word);
      if (!NUMBER.test(digits)) return;
      const add = (power) => found.add(numberOf(digits, power).value);
      add(0);
      const measure = measured(digits, words, i);
      if (measure) found.add(`${measure.value} ${measure.unit}`);
      const [after = '', ten, hat, ...power] = words.slice(i + 1, i + 5);
      const scale = scaleOf(SCALES, after);
      if (scale) add(scale);
      const exponent = power.join('');
      if (after === '×' && ten === '10' && hat === '^' && /^-?\d{1,2}$/.test(exponent)) {
        add(Number(exponent));
      }
      if (Number(digits) < 1) add(2);
    });
  }
  return found;
}

/**
 * Whether a number is among the known ones, or is one of them rounded to the
 * last digit shown. Zeros at the end can be rounding too, as in 8,000 for 8,192,
 * when that changes the number by 5% or less.
 */
function isKnown({ digits, power, value, unit }, known) {
  const decimals = digits.split('.')[1]?.length ?? 0;
  const last = 10 ** (power - decimals);
  const zeros = digits.replace('.', '').match(/0*$/)[0].length;
  const allowed = Math.max(last / 2, Math.min((last * 10 ** zeros) / 2, value / 20));
  // The small addition covers decimal fractions that a computer cannot hold exactly.
  const margin = allowed + 1e-9 * Math.max(value, allowed);
  for (const other of known) {
    const [number, itsUnit] = typeof other === 'string' ? other.split(' ') : [other];
    if (itsUnit === unit && Math.abs(number - value) <= margin) return true;
  }
  return false;
}

/** The numbers of `text` without a source among `known`, as the text writes them. */
export function unsourced(text, known) {
  const hasSource = (number) =>
    isKnown(number, known) || Boolean(number.measure && isKnown(number.measure, known));
  const values = numbersIn(text)
    .filter((number) => !hasSource(number))
    .map(({ value }) => value);
  return [...new Set(values)]
    .sort((a, b) => a - b)
    .map((value) => value.toLocaleString('en-US', { maximumFractionDigits: 12 }));
}
