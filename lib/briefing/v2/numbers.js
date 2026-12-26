// Compares the numbers a result sentence states with the ones in its quote.
// The quote is read generously and the sentence strictly, so that a rounded,
// spelled-out, or rescaled value passes and a different one does not.

import { escapeRegex, findCitedIds } from '../../arxiv/ids.js';

const CARDINALS = Object.fromEntries(
  (
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen ' +
    'fifteen sixteen seventeen eighteen nineteen'
  )
    .split(' ')
    .map((word, i) => [word, i])
);
'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ').forEach((word, i) => {
  CARDINALS[word] = 10 * (i + 2);
});
const SCALE_WORD = 'hundred|thousand|million|billion|trillion';
const SCALE_AFTER = new RegExp(`^[\\s-]*(${SCALE_WORD})\\b`);
// Scale words, count suffixes ("70B"), and SI prefixes.
const MULTIPLIERS = {
  hundred: 100,
  thousand: 1e3,
  million: 1e6,
  billion: 1e9,
  trillion: 1e12,
  T: 1e12,
  B: 1e9,
  G: 1e9,
  M: 1e6,
  K: 1e3,
  k: 1e3,
  c: 1e-2,
  m: 1e-3,
  μ: 1e-6,
  n: 1e-9,
  p: 1e-12,
};
// Units that do not follow the prefix rule, in terms of one that does.
const OTHER_UNITS = [
  [/^(?:Å|[Aa]ngstroms?)$/, 'm', 1e-10],
  [/^microns?$/, 'm', 1e-6],
  [/^arcmin(?:utes?)?$/, 'as', 60],
  [/^arcsec(?:onds?)?$/, 'as', 1],
  [/^sec(?:onds?)?$/, 's', 1],
  [/^min(?:utes?)?$/, 's', 60],
  [/^(?:hr|hours?)$/, 's', 3600],
  [/^days?$/, 's', 86400],
  [/^years?$/, 's', 3.156e7],
];
const PREFIXED_UNIT = /^([TGMkcmμnp]?)(Hz|eV|pc|Jy|yr|as|[mgsKG])$/;

// The unit after a number as [what it measures, factor], or null.
function unitOf(after) {
  const suffix = after.match(/^([kKMBT])(?![\p{L}\d])/u);
  if (suffix) return ['count', MULTIPLIERS[suffix[1]]];
  const word = after.match(/^[\s-]*(\p{L}+)(?![\p{L}\d])/u)?.[1] ?? '';
  const other = OTHER_UNITS.find(([pattern]) => pattern.test(word));
  if (other) return other.slice(1);
  const [, prefix, base] = word.match(PREFIXED_UNIT) ?? [];
  if (!base || word === 'as') return null;
  const factor = prefix ? MULTIPLIERS[prefix] : 1;
  return base === 'yr' ? ['s', factor * 3.156e7] : [base, factor];
}

// Other words that state a value. They count in a quote alone.
const PHRASES = [
  [/\bhal(?:f|ves|ved|ving)\b/i, 0.5],
  [/\bthirds?\b/i, 1 / 3],
  [/\btwo[- ]thirds\b/i, 2 / 3],
  [/\bquarters?\b/i, 0.25],
  [/\bthree[- ]quarters\b/i, 0.75],
  [/\b(?:twice|doubl(?:e|es|ed|ing)|pair|both)\b/i, 2],
  [/\btripl(?:e|es|ed|ing)\b/i, 3],
  [/\bdozen\b/i, 12],
  [/\border of magnitude\b/i, 10],
];

const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const FRACTION = /(?<![\d./])(\d+)\s*[/⁄]\s*(\d+)(?![\d/]|\.\d)/g;
const LOOSE =
  /(?:\b(?:about|around|roughly|nearly|almost|approximately|some|over|under|above|below|(?:more|less|fewer) than|at (?:least|most)|up to)|[~∼≈<>≤≥])\s*$/i;

const DIGITS = String.raw`\d+(?:\.\d+)?`;
// "2 to 5" and "1, 3 and 5".
const SERIES = String.raw`(?<!\d,)${DIGITS}(?:(?:,\s+-?${DIGITS})+,?)?\s+(?:to|and|or)\s+-?${DIGITS}`;
const SHARED_POWER = new RegExp(
  String.raw`(?<![\d.⌃]|⌃-)(${SERIES}|${DIGITS}(?:[\s(,]*[±+–-]\s*${DIGITS})+)([\s)]*)[×x*]\s*10⌃([-+]?\d+)`,
  'g'
);
const PERCENT = String.raw`\s*(?:%|per\s?cent)`;
const SHARED_PERCENT = new RegExp(
  String.raw`(?<![\d.⌃]|⌃-)(?:${SERIES}|${DIGITS}\s*[–-]\s*${DIGITS})(?=${PERCENT})`,
  'g'
);
// Marks every number of a series but the last with the factor it may share.
const markShared = (series, factor) =>
  series.replace(/\d+(?:\.\d+)?(?=.*[^\d.]\d)/g, `$&⌄${factor}`);

// "12 000" with a plain space, which can also be two numbers.
const SPACED_THOUSANDS = /(?<![\d.,⌃])\d{1,3}(?: \d{3})+(?!\d|[.,]\d)/g;
const joinDigits = (digits) => digits.replace(/ /g, '');

// Words that state a direction, so that "fell by 1.2" supports "−1.2", and
// quantities whose sign depends on a convention, such as a power-law index.
const DIRECTION = new RegExp(
  String.raw`\b(?:minus|negative|anti-?correlat|inverse|decreas|declin|dimin|reduc|degrad|remov|` +
    String.raw`drop|fall|fell|shrink|shrank|subtract|deficit|sav(?:e|ing)|los[ets]|cut(?:s|ting)?\b|` +
    String.raw`lower|less\b|fewer|below|under\b|down(?:wards?)?\b|behind|trail|lags?\b|before|earl(?:y|ier)|` +
    'small|short|weak|faint|bright|cool|cold|slow|fast|quick|cheap|worse|better|improv|prefer|' +
    'under-?(?:estimat|predict|shoot|perform|produc|abundan|dens|lumin)|suppress|attenuat|dip(?:s|ped)?\\b|dim(?:s\\b|m)|contract|narrow|deteriorat|worsen|hurt|penal|cost|retrograde|' +
    'halv|regress(?:es|ed)\\b|trim|tighten|collaps|plummet|tumbl|sink|sank|slip|erod|damp|quench|discount|young|' +
    'favou?r|poor|deplet|sub-?solar|south|west|blue-?shift|inflow|infall|approach|absor|offset|shift|gap|discrepan|' +
    String.raw`differ(?:s|ed|ence|ences)?\b|power[- ]law|ind(?:ex|ices)|exponent|equivalent width)`,
  'i'
);

// Plain text from the paper's LaTeX: `$3{,}000 \times 10^{-4}$` reads
// "3,000 × 10^-4". Exponents stay on powers of ten. Other superscripts and all
// subscripts go, except the signed ones that state an uncertainty. "±" also marks
// a signed exponent, as in "E^-2.7". A shared power of ten and a bracketed
// uncertainty are written out: "1.2(3) × 10^9" reads "1.2 × 10^9 ± 0.3 × 10^9".
// Without a bracket the power may belong to the last number alone, so "⌄" marks
// it as a second reading of the others. A shared per cent sign is marked too.
function plain(text) {
  return String(text ?? '')
    .replace(/[⁰¹²³⁴-⁹⁺⁻]+/g, (run) => {
      const digits = [...run].map((c) =>
        c === '⁻' ? '-' : c === '⁺' ? '+' : SUPERSCRIPTS.indexOf(c)
      );
      return `^{${digits.join('')}}`;
    })
    .replace(/\{,\}/g, ',')
    .replace(/(\d)(?:\\[,;:! ]|[\u00a0\u2009\u202f])(?=\d{3}(?!\d))/g, '$1')
    .normalize('NFKC')
    .replace(/[\u2010-\u2012\u2212]/g, '-')
    .replace(/\$\s*([-+])\s*\$/g, '$1')
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/\\(?:times|cdot)(?![a-zA-Z])|[·⋅]/g, '×')
    .replace(/\\pm(?![a-zA-Z])|\+\/?-/g, '±')
    .replace(/\\%/g, '%')
    .replace(/\\(?:mathrm|text|rm|mathbf|textbf|textit|emph|operatorname)(?![a-zA-Z])/g, '')
    .replace(/\\(?:up|text)?mu(?![a-zA-Z])(?:[\s${}]*(?=[a-zA-Z]))?/g, 'μ')
    .replace(/\\AA(?![a-zA-Z])/g, 'Å')
    .replace(/\^\s*\{?\s*\\circ(?![a-zA-Z])\s*\}?/g, '°')
    .replace(/_\s*\{?\s*\\(?:odot|oplus)(?![a-zA-Z])\s*\}?/g, '⊙')
    .replace(/(?<![\d.])10\s*\^\s*\{?\s*([-+]?\d+(?:\.\d+)?)\s*\}?/g, '10⌃$1')
    .replace(
      /([\p{L})\]}]\s*)?([_^])\s*(?:\{([^{}]*)\}|([-+]?\w+))/gu,
      (_, base, mark, braced, bare) => {
        const script = (braced ?? bare).trim();
        const isUnitPower = mark === '^' && /^-\s*\d+$/.test(script);
        const isSigned = /^[-+±]\s*\d*\.?\d+$/.test(script) && !isUnitPower;
        if (!isSigned) return base ?? '';
        return base ? `${base} ${script.replace(/^[-+]/, '±')} ` : ` ${script} `;
      }
    )
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[${}\\~\s]+/g, ' ')
    .replace(/--+/g, '–')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/(\d+\.(\d+))\((\d+)\)/g, (_, value, decimals, digits) => {
      const error = (Number(digits) / 10 ** decimals.length).toFixed(decimals.length);
      return `${value} ± ${error}`;
    })
    .replace(SHARED_POWER, (raw, values, gap, power) => {
      const isBracketed = gap.includes(')');
      // "5, −3 × 10^4" is two numbers. A list has "and", "or" or "to".
      if (!isBracketed && values.includes(',') && !/[a-z]/.test(values)) return raw;
      return isBracketed
        ? values.replace(/\d+(?:\.\d+)?/g, `$& × 10⌃${power} `)
        : `${markShared(values, power)} × 10⌃${power}`;
    })
    .replace(SHARED_PERCENT, (series) => markShared(series, '%'));
}

const NUMBER = new RegExp(
  // No letter, digit, "word-", or "word/" before it: "DR2", "GPT-4", and "S8" are names.
  '(?<![\\p{L}\\d.⌃]|\\p{L}[-/])' +
    '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?|\\.\\d+)' +
    '(?:⌄([-+]?\\d+|%))?' +
    '(?:[eE]([-+]?\\d+)(?!\\w)|\\s*[×x*]\\s*10⌃([-+]?\\d+)|⌃([-+]?\\d+(?:\\.\\d+)?))?' +
    `(${PERCENT})?`,
  'gu'
);

// "Planck" before 2018, "Llama 3.1" before 70B, and "J1713" before +0747.
const NAME_BEFORE = /(?<![\p{L}\d.])([\p{L}\d.]*\p{Lu}[\p{L}\d.]*(?:[\s-]\d[\d.]*)*[\s+–-])$/u;
// "3C" and "4FGL", and the first letters of "47 Tuc" or "47 Tucanae".
const NAME_AFTER = /^(?:\p{Lu}+|\s\p{Lu}\p{Ll}{2})/u;

// The sign written before a number: "-", "+", or "" for none. "±" stands for one
// that can be either, such as an uncertainty, an en dash, or the hyphen of a
// range, which follows a number or its unit ("7B-70B"). A sign before a bracket
// belongs to the number in it, as in "-(1.2 ± 0.3)".
const RANGE_START = /[\p{L}\d%°′″\p{So}][^\s=<>≤≥≲≳≃~∼≈([{,;:|—]*$/u;
// "ResNet-18, -50 and -101" and "Llama-2-7B, -13B" shorten names.
const SHORTENED_NAME =
  /(?<![^\s,/])[^\p{L}\s,/]*(\p{L}[^\s,/]*)(?:-\d[^\s,/]*(?:,? (?:and|or) |, ))+-$/u;
function signBefore(lead) {
  const [, sign, gap] = lead.match(/([-+–±])([\s(]*)$/) ?? [];
  if (!sign) return '';
  const before = lead.slice(0, -1 - gap.length);
  if (sign === '±' || sign === '–' || gap || RANGE_START.test(before) || /\d\s+$/.test(before))
    return '±';
  return sign === '+' ? '+' : '-';
}

// The symbol that an equation gives the number to: "w" in "w = -1.2".
const symbolBefore = (lead) => lead.match(/([^\s=(,;]+)\s*=\s*-?$/)?.[1];

// Each number with the values it may state: as written, and scaled by its unit.
function digitNumbers(text) {
  const out = [];
  for (const m of text.matchAll(NUMBER)) {
    const [match, digits, shared, e, times, power, percent] = m;
    const raw = match.replace(/⌄(?:%|[-+]?\d+)/, '').trim();
    const after = text.slice(m.index + match.length);
    // Long enough for every pattern below, and short for the sake of speed.
    const lead = text.slice(Math.max(0, m.index - 300), m.index);
    // "3D", "2nd", and the 21 cm line are names.
    if (/^(?:[Dd]|st|nd|rd|th)\b/.test(after)) continue;
    if (raw === '21' && /^[-\s]?cm\b/.test(after)) continue;

    const bare = digits.replace(/,/g, '');
    const decimals = bare.split('.')[1]?.length ?? 0;
    const [words, word] = after.match(SCALE_AFTER) ?? [''];
    const scale = 10 ** Number(e ?? times ?? 0) * (word ? MULTIPLIERS[word] : 1);
    let value = Number(bare) * scale;
    // Half of the last digit given. Trailing zeros may come from rounding too.
    let slack = 0.5 * 10 ** -decimals * scale;
    if (power !== undefined) {
      value = 10 ** Number(power);
      slack = value * 0.05;
    } else if (!decimals) {
      const zeros = bare.match(/0*$/)[0].length;
      slack = Math.max(slack, Math.min(slack * 10 ** zeros, value * 0.05));
    }

    const [base, factor] = percent ? ['%', 0.01] : (unitOf(after.slice(words.length)) ?? []);
    const values = [[value, slack]];
    if (base) values.push([value * factor, slack * factor]);
    if (power !== undefined) values.push([Number(power), 0.05]);
    if (shared && shared !== '%') values.push([value * 10 ** shared, slack * 10 ** shared]);
    const isYear = /^(?:19|20)\d\d$/.test(raw) && !word && (!base || after.startsWith('s'));
    const before = lead.match(NAME_BEFORE)?.[1];
    const behind = base ? undefined : after.match(NAME_AFTER)?.[0];
    const shortened = !decimals && lead.match(SHORTENED_NAME)?.[1];
    out.push({
      raw,
      values,
      base,
      shared,
      sign: shortened ? '±' : signBefore(lead),
      symbol: symbolBefore(lead),
      names: [
        isYear && raw,
        before && before + raw,
        behind && raw + behind,
        shortened && `${shortened}-${raw}`,
      ].filter(Boolean),
      isLoose: LOOSE.test(lead),
    });
  }
  return out;
}

const CARDINAL = `${Object.keys(CARDINALS).join('|')}|${SCALE_WORD}`;
const CARDINAL_RUN = new RegExp(
  `(?<![\\p{L}-]|\\d\\s*)(?:${CARDINAL})(?:(?:[-\\s]|\\sand\\s)(?:${CARDINAL}))*(?=(?:-?fold)?(?!\\p{L}))`,
  'giu'
);

// "one hundred and twenty" as 120.
function wordNumbers(text) {
  return [...text.matchAll(CARDINAL_RUN)].map(([raw]) => {
    let total = 0;
    let group = 0;
    for (const word of raw.toLowerCase().split(/[-\s]+/)) {
      if (word === 'and') continue;
      if (word in CARDINALS) group += CARDINALS[word];
      else if (word === 'hundred') group = (group || 1) * 100;
      else {
        total += (group || 1) * MULTIPLIERS[word];
        group = 0;
      }
    }
    const value = total + group;
    return { raw, values: [[value, value * 0.05]], names: [] };
  });
}

// `plain` drops the "-2" of "r^{-2}" and the "3.5" of "M^{3.5}" along with unit
// powers such as "cm^{-2}". A sentence about a slope or an exponent may state them.
const POWER_LAW =
  /\b(?:slopes?|gradients?|ind(?:ex|ices)|exponents?|power|scaling of|scal(?:es?|ed|ing) (?:\w+ )?(?:as|with|like))\b/i;
const DROPPED_POWER = /(?<!10[}$\s]*)\^[\s{]*([-−]?)\s?(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+))?/g;
const powerLawNumbers = (text, quote) =>
  POWER_LAW.test(text)
    ? [...quote.matchAll(DROPPED_POWER)].map(([, sign, a, b = 1]) => ({
        values: [[a / b]],
        sign: sign && '-',
      }))
    : [];

function quotedNumbers(quote) {
  const phrases = PHRASES.filter(([pattern]) => pattern.test(quote)).map(([, value]) => value);
  const fractions = [...quote.matchAll(FRACTION)].map((m) => ({
    values: [[m[1] / m[2]]],
    sign: signBefore(quote.slice(0, m.index)),
  }));
  return [
    ...digitNumbers(quote),
    ...digitNumbers(quote.replace(SPACED_THOUSANDS, joinDigits)),
    ...wordNumbers(quote),
    ...phrases.map((value) => ({ values: [[value]] })),
    ...fractions,
  ];
}

// Two numbers that both carry a unit of the same kind agree only once scaled:
// 1.4 GHz is not 1.4 MHz. Otherwise either reading of each may match.
function readingsAgree(stated, quoted) {
  const isScaled = stated.base && stated.base === quoted.base;
  const readings = ({ values }) => (isScaled ? values.slice(1, 2) : values);
  return readings(stated).some(([value, slack]) =>
    readings(quoted).some(
      ([q]) => Math.abs(q - value) <= Math.max(slack, stated.isLoose ? 0.1 * q : 0) + 1e-9 * q
    )
  );
}

// The first number of "5–10%" reads as 5 and as 5%. Two of them are read alike, so
// that "0.05–10%" is wrong for "5–10%".
function agree(stated, quoted) {
  if (readingsAgree(stated, quoted)) return true;
  const [isStatedShared, isQuotedShared] = [stated, quoted].map((n) => n.shared === '%');
  if (isStatedShared === isQuotedShared) return false;
  return isStatedShared
    ? readingsAgree(asPercent(stated), quoted)
    : readingsAgree(stated, asPercent(quoted));
}

function asPercent(number) {
  const [asWritten] = number.values;
  return { ...number, base: '%', values: [asWritten, asWritten.map((v) => v / 100)] };
}

const withoutCitedIds = (text) =>
  findCitedIds(text).reduceRight((out, c) => `${out.slice(0, c.start)} ${out.slice(c.end)}`, text);

/**
 * The numbers in `text` that `quote` does not state, as written.
 *
 * A name such as "Planck 2018" or "47 Tuc" and a bare year pass when the paper has
 * them.
 *
 * @param {string} text   one sentence of the briefing
 * @param {string} quote  the paper's sentence that supports it
 * @param {string} [paperText]
 * @returns {string[]}
 */
export function numbersMissingFromQuote(text, quote, paperText = '') {
  const quotation = plain(quote);
  const quoted = [...quotedNumbers(quotation), ...powerLawNumbers(text, String(quote ?? ''))];
  const source = plain(`${quote}\n${paperText}`);
  const isQuoted = (number) => quoted.some((q) => agree(number, q));
  const isNamed = ({ names }) =>
    names.some((name) => {
      const words = name
        .split(/[\s–-]+/)
        .map(escapeRegex)
        .join('[\\s–-]*');
      return new RegExp(
        `(?<![\\p{L}\\d.])${words}${/\d$/.test(name) ? '(?!\\.?\\d)' : ''}`,
        'u'
      ).test(source);
    });
  const prose = plain(withoutCitedIds(String(text ?? '')))
    .replace(FRACTION, (raw, a, b) => (isQuoted({ values: [[a / b, 0.005]] }) ? ' ' : raw))
    .replace(SPACED_THOUSANDS, (raw) =>
      isQuoted(digitNumbers(joinDigits(raw))[0]) ? joinDigits(raw) : raw
    );
  const stated = [
    ...digitNumbers(prose),
    // Small number words are ordinary English ("one of two datasets").
    ...wordNumbers(prose).filter((n) => n.values[0][0] > 12),
  ];
  // "−1.2" needs a minus sign in the quote, unless the quote gives the direction in
  // words or the sentence states an interval such as "−5 to 5". "+1.2" and "w = 1.2"
  // are wrong for "−1.2" and "w = −1.2", unless the sentence gives the direction. An
  // unsigned number can be a magnitude and passes.
  const isInterval = ({ raw }) => stated.some((n) => n.raw === raw && n.sign !== '-');
  const signsAgree = (number, q) => {
    if (number.sign === '-') {
      return ['-', '±'].includes(q.sign) || DIRECTION.test(quotation) || isInterval(number);
    }
    const isPositive = number.sign === '+' || (number.symbol && number.symbol === q.symbol);
    return !(isPositive && q.sign === '-') || DIRECTION.test(prose);
  };
  const isSupported = (number) => quoted.some((q) => agree(number, q) && signsAgree(number, q));
  const missing = stated.filter((n) => !isSupported(n) && !isNamed(n));
  const written = (n) => `${isQuoted(n) && n.sign ? n.sign : ''}${n.raw}`.replace('⌃', '^');
  return [...new Set(missing.map(written))];
}
