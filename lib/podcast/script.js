// The podcast script: its schema, and the checks that decide whether it may
// be voiced. Every check here is deterministic; whether the claims match the
// papers is /api/check-briefing's job (see scriptAsBriefing).

import { z } from 'zod';
import { podcastLengthInfo, WORDS_PER_MINUTE } from '../notebooklm/podcastLength.js';
import { PAPER_MARK, toPlainSpokenText, toReadableText, toSpokenText, wordsOf } from './marks.js';

const SPEAKERS = ['A', 'B'];

// Google's speech models return at most 16,384 tokens a request, 10.9 minutes.
// Each chapter is one request, and one that is cut off can't be finished by
// asking again, so the limit leaves room for a slow voice.
export const MAX_CHAPTER_WORDS = 900;

// How far outside the preset's range a script may run before it is sent back.
const LENGTH_TOLERANCE = 0.25;

// Models like typographic hyphens; a plain one is always read right.
const spokenText = z
  .string()
  .transform((text) => text.replace(/[\u2010\u2011]/g, '-').trim())
  .pipe(z.string().min(1));

const ScriptSchema = z.object({
  title: z.string().min(1),
  chapters: z
    .array(
      z.object({
        title: z.string().min(1),
        paperIds: z.array(z.string()),
        turns: z.array(z.object({ speaker: z.enum(SPEAKERS), text: spokenText })).min(1),
      })
    )
    .min(1),
});

// One schema serves all three calls, because Anthropic's prompt cache is lost
// when the schema changes. `notes` holds the editor's plan or the producer's
// list of problems, and validateScript drops it.
export const SCRIPT_JSON_SCHEMA = {
  type: 'object',
  required: ['notes', 'title', 'chapters'],
  additionalProperties: false,
  properties: {
    notes: { type: 'string' },
    title: { type: 'string' },
    chapters: {
      type: 'array',
      items: {
        type: 'object',
        required: ['title', 'paperIds', 'turns'],
        additionalProperties: false,
        properties: {
          title: { type: 'string' },
          paperIds: { type: 'array', items: { type: 'string' } },
          turns: {
            type: 'array',
            items: {
              type: 'object',
              required: ['speaker', 'text'],
              additionalProperties: false,
              properties: {
                speaker: { type: 'string', enum: SPEAKERS },
                text: { type: 'string' },
              },
            },
          },
        },
      },
    },
  },
};

// Units that mean nothing else, and ones that count only after a number or
// another unit ("muon g-2" and "K-2" are not exponents).
const CLEAR_UNIT = '(?:[kcm]m|[kMG]pc|[MG]yr|arcsec|[kMGT]eV|erg|[mµ]?Jy)';
const ANY_UNIT = `(?:${CLEAR_UNIT}|m|nm|pc|AU|s|min|h|day|yr|sr|deg|beam|[kM]?Hz|k?g|K|J|ph|dex|eV)`;

// Text a voice reads wrongly or not at all. The named forms come first, for a
// useful message; the last entries refuse every character that isn't a Latin
// letter (accents included: author names need them), a digit, or punctuation
// that a voice passes over or knows how to say. A plus sign is fine only
// between digits, as in "J0030+0451".
const UNSPEAKABLE = [
  [/https?:|www\.|\b[a-z][\w-]*\.(?:org|com|net|edu|gov|io)\b/i, 'a web address'],
  [
    /\b(?:\d\d(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?\b/,
    'an arXiv ID outside [[ ]]',
  ],
  [/\d[eE][-+]?\d{1,2}\b/, 'a power of ten in notation'],
  [
    /(?<!\()\b10[-–]\d{1,2}\b(?!\s*(?:%|percent|times|minute|hour|day|week|month|year|paper|star|galax|object|layer))/,
    'a power of ten in notation',
  ],
  [
    new RegExp(`\\b${CLEAR_UNIT}-[1-4]\\b|(?<=\\d\\s?|\\b${ANY_UNIT}\\s)${ANY_UNIT}-[1-4]\\b`),
    'a unit with an exponent',
  ],
  [/\b[kc]m[23]\b/, 'a unit with an exponent'],
  [/<[^<>]*>/, 'a sound the voices do not have'],
  [
    /\|[^|]*\|/,
    'a reaction between bars that is over 30 characters, or has a number or symbol in it',
  ],
  [/\((?:(?:laugh|chuckl|sigh)[^)]*|pause|beat|music)\)/i, 'a stage direction'],
  [/^\s*(?:(?:speaker|host)\s+)?[AB]:/i, 'a speaker label'],
  [/[\u1D2C-\u1D6A\u2070-\u209F]|(?<=\d\s?)Å(?!\p{L})|(?<!\d)\+|\+(?!\d)/u, 'a symbol'],
  [/[^\p{Script=Latin}\p{M}\d\s.,;:!?'"()%&/+\-–—’‘“”…ʻʼ]/u, 'a symbol'],
];

/** The first thing in `text` a voice can't read, or null. */
export function findUnspeakable(text) {
  const rest = wordsOf(text).replace(PAPER_MARK, ' ');
  for (const [pattern, what] of UNSPEAKABLE) {
    const hit = rest.match(pattern);
    if (hit) return { what, found: hit[0] };
  }
  return null;
}

// A mark that seems to stand where a word should: after a word that needs one,
// or as the subject of a sentence. The voices skip it, so the producer is told.
const NEEDED_MARK =
  /(?<![\p{L}\d-])(?:[Tt]he|[Ii]s|was|called|and|or|[Ss]ee|by|of|as|than)\s+\[\[|(?:^|(?<!\b(?:al|vs))[.?!]\s+)\[\[[^\]]*\]\],?\s+\p{Ll}/u;

const marksIn = (text) => [...text.matchAll(PAPER_MARK)].map((m) => m[1]);

export const countSpokenWords = (turns) =>
  turns.reduce((n, t) => n + toSpokenText(wordsOf(t.text)).split(/\s+/).filter(Boolean).length, 0);

/**
 * Check a script against the papers it may cite and the length asked for.
 *
 * @param {unknown} raw
 * @param {{ paperIds: string[], length?: string }} context `length` is a
 *   preset id; leave it out to skip the length check.
 * @returns {{ script: Object|null, errors: string[], warnings: string[], lengthNote: string|null }}
 *   `errors` block voicing. `warnings` go to the producer. `lengthNote` only says that the episode will run
 *   short or long.
 */
export function validateScript(raw, { paperIds, length }) {
  const parsed = ScriptSchema.safeParse(raw);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((i) => `${i.path.join('.') || 'script'}: ${i.message}`);
    return { script: null, errors, warnings: [], lengthNote: null };
  }
  const script = parsed.data;
  const known = new Set(paperIds);
  const errors = [];
  const warnings = [];

  script.chapters.forEach((chapter, i) => {
    const where = `chapter ${i + 1} ("${chapter.title}")`;
    const marked = new Set();
    chapter.turns.forEach((turn, j) => {
      if (!/[\p{L}\d]/u.test(toSpokenText(wordsOf(turn.text))))
        errors.push(`${where}, turn ${j + 1} has no words`);
      if (NEEDED_MARK.test(wordsOf(turn.text))) {
        warnings.push(
          `${where}, turn ${j + 1} needs a [[mark]] to make sense, but nobody hears it`
        );
      }
      const hit = findUnspeakable(turn.text);
      if (hit) errors.push(`${where}, turn ${j + 1} contains ${hit.what}: "${hit.found}"`);
      for (const id of marksIn(turn.text)) {
        marked.add(id);
        if (!known.has(id)) errors.push(`${where}, turn ${j + 1} cites an unknown paper: ${id}`);
      }
    });
    for (const id of chapter.paperIds) {
      if (!known.has(id)) errors.push(`${where} lists an unknown paper: ${id}`);
      else if (!marked.has(id)) errors.push(`${where} lists ${id} but never says [[${id}]]`);
    }
    for (const id of marked) {
      if (known.has(id) && !chapter.paperIds.includes(id)) {
        errors.push(`${where} says [[${id}]] but does not list it in paperIds`);
      }
    }
    if (!chapter.turns.some((t) => /[\p{L}\d]/u.test(toPlainSpokenText(t.text)))) {
      errors.push(`${where} has only reactions`);
    }
    const words = countSpokenWords(chapter.turns);
    if (words > MAX_CHAPTER_WORDS) {
      errors.push(`${where} has ${words} words; the limit is ${MAX_CHAPTER_WORDS}`);
    }
  });

  return { script, errors, warnings, lengthNote: length ? describeLength(script, length) : null };
}

function describeLength(script, length) {
  const { min, max } = wordBudget(length);
  const words = script.chapters.reduce((n, c) => n + countSpokenWords(c.turns), 0);
  if (words >= min * (1 - LENGTH_TOLERANCE) && words <= max * (1 + LENGTH_TOLERANCE)) return null;
  return `the script has ${words} words, outside the ${min} to ${max} asked for`;
}

/** The spoken-word range of a length preset. */
export function wordBudget(length) {
  const { minMinutes, maxMinutes } = podcastLengthInfo(length);
  return { min: minMinutes * WORDS_PER_MINUTE, max: maxMinutes * WORDS_PER_MINUTE };
}

/**
 * The script in the briefing's shape, so that /api/check-briefing audits it
 * against the papers with the same prompt and standard as the briefing. The
 * check has to know how the hosts talk: B may guess wrong before A gives the
 * result, and both round numbers.
 */
export function scriptAsBriefing(script) {
  return {
    executiveSummary:
      'This is the script of a two-host podcast about a briefing. Host B sometimes guesses or asks before host A gives the result, and that is not a claim about a paper, numbers included, unless a wrong guess is left standing. A number rounded for speech is supported when it agrees with the source to the precision that is spoken. An opinion that a host gives as their own is editorial synthesis, and so is general background that any researcher in the field knows. Every other number, and every named paper or result, needs support in the sources; arithmetic on their numbers counts as support when it is right.',
    themes: script.chapters.map((c) => ({
      title: c.title,
      paperIds: c.paperIds,
      argument: c.turns.map((t) => `${t.speaker}: ${toReadableText(t.text)}`).join('\n'),
    })),
  };
}
