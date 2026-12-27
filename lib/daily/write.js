// Writes the briefing, has it checked, and has it corrected. Code checks the
// numbers, quotes and ids. One model compares the text with its sources, and
// another reads the page without them.

import { normalizeArxivId } from '../arxiv/ids.js';
import { wrapPaper } from '../llm/paperBatch.js';
import { isOptional, unusableReply } from './askModel.js';
import {
  BRIEFING_SCHEMA,
  CHANGES_SCHEMA,
  REQUIRED,
  createChecker,
  explained,
  fieldsOf,
  fitSchema,
  link,
  list,
  object,
  placeOf,
  settleProblems,
  text,
  tidyBriefing,
  withChanges,
} from './briefing.js';
import { fillPrompt, skillRules } from './skillRules.js';
import { sourceNumbers, unsourced } from './sourceChecks.js';

const RULES = [
  'The page, from top to bottom',
  'One paper',
  'How to explain',
  'Earlier papers',
  'Style',
];
// Twelve papers take about 8,000 tokens, and a model reasons before it writes.
export const WRITING_TOKENS = 20_000;
const FIX_ROUNDS = 2;

/**
 * Calls as long as those for `count` papers will be, for the cost limit.
 * `earlierTokens` is the length of the notes on earlier papers.
 */
export function writingCalls(count, earlierTokens, { writing, checking }) {
  // The rules, the profile and the next papers, then notes and abstracts.
  const tokensIn = 20_000 + 3_000 * count + earlierTokens;
  return [
    { model: writing, tokensIn, replyTokens: WRITING_TOKENS }, // The briefing.
    { model: writing, tokensIn, replyTokens: WRITING_TOKENS }, // Its corrections.
    { model: checking, tokensIn },
    { model: checking, tokensIn: 10_000 },
  ];
}

const READER_PARTS = ['problem', 'idea', 'result', 'limit'];
const COLD_READ_SCHEMA = object({
  papers: list(
    object({
      id: text,
      ...Object.fromEntries(READER_PARTS.map((part) => [part, text])),
      lost: list(text),
    })
  ),
});
const FACT_CHECK_SCHEMA = object({
  problems: list(object({ where: text, field: text, quote: text, what: text })),
});

const gradeLine = ({ fit, strength, reason }) => `Fit ${fit}, Strength ${strength}. ${reason}`;

/** A paper that was read, with everything that its entry can use. */
function describeRead(paper, { grades, notes, texts, related, earlier }) {
  const note = notes.get(paper.id);
  const source = texts.get(paper.id);
  const abstract = paper.abstract ?? '';
  const strange = unsourced(note.text, sourceNumbers(source.text, paper.title, abstract));
  const figures = source.figures.map(({ id, caption }) => `- ${id}: ${caption}`);
  return [
    `${paper.title}\n${(paper.authors ?? []).slice(0, 3).join(', ')}`,
    gradeLine(grades.get(paper.id)),
    note.read === 'part' && 'Read in part.',
    `Abstract: ${abstract}`,
    `Notes:\n\n${note.text}`,
    strange.length > 0 && `Numbers to avoid: ${strange.join(', ')}`,
    figures.length > 0 && `Figures:\n${figures.join('\n')}`,
    ...related.get(paper.id).map(({ id, line }) => {
      const found = earlier.get(id);
      return `Earlier: ${line}${found ? `\nNotes on ${id}:\n\n${found}` : ''}`;
    }),
  ]
    .filter(Boolean)
    .join('\n\n');
}

const inPaper = (paper, body) => wrapPaper(`id="${paper.id}"`, body);

/** The page as its reader sees it, without the notes and the grades. */
function pageText({ headline, lede, themes, also }) {
  const paperText = (paper) =>
    [
      `### ${paper.short} (${paper.id})`,
      paper.pitch,
      paper.text,
      paper.for_reader && `For your work: ${paper.for_reader}`,
      paper.more && `How it works: ${paper.more}`,
    ]
      .filter(Boolean)
      .join('\n\n');
  return [
    `# ${headline}`,
    lede,
    ...themes.flatMap((theme) => [
      `## ${theme.title}`,
      theme.intro,
      ...theme.papers.map(paperText),
    ]),
    ...(also.length > 0 ? ['## Also worth knowing', ...also.map(({ line }) => line)] : []),
  ].join('\n\n');
}

// What the checkers and the corrector see of the briefing.
const plain = (briefing) => {
  const { headline, lede, themes, also, missed } = briefing;
  return JSON.stringify({ headline, lede, themes, also, missed }, null, 1);
};

/** The named field, then every field of its entry, then the whole briefing. */
function textsAt(briefing, { where, field }) {
  const fields = fieldsOf(briefing);
  const there = fields.filter((entry) => entry.where === where);
  const named = there.filter((entry) => entry.field === field);
  return [named, there, fields].map((list) => list.map(({ value }) => value).join('\n\n'));
}

/** The whole sentence around `words`, up to and with its end mark. */
function sentenceWith(words, text) {
  const start = text.indexOf(words);
  const end = start + words.length;
  const from = text.slice(0, start).search(/[^.!?\n]*$/);
  const rest = /[.!?]$/.test(words) ? 0 : text.slice(end).search(/[.!?](?=\s|$)|\n|$/) + 1;
  return text.slice(from, end + rest).trimStart();
}

/**
 * Whether the sentence that a fact check found is still in the briefing. Without
 * that sentence in the old text, whether the nearest text is as it was.
 */
function stillStands(fact, before, after) {
  const { words } = fact;
  const [old, now] = [textsAt(before, fact), textsAt(after, fact)];
  const place = words ? old.findIndex((text) => text.includes(words)) : -1;
  if (place !== -1) return now[place].includes(sentenceWith(words, old[place]));
  const nearest = old.findIndex((text) => text);
  return now[nearest] === old[nearest];
}

/**
 * @typedef {Object} WritingInput
 * @property {object[]} read  the papers with notes, best first
 * @property {object[]} others  the next papers in the ranking
 * @property {Map<string, object>} grades
 * @property {Map<string, {id: string, line: string}[]>} related  earlier papers for each paper
 * @property {import('./briefing.js').Material} material
 */

/** The steps that write, correct and review a briefing from this input. */
export async function openWriter({ ask, models, reader, input, log }) {
  const { read, others, grades, related, material } = input;
  const rules = await skillRules('writing.md', RULES);
  const chosenText = read
    .map((paper) => inPaper(paper, describeRead(paper, { ...material, grades, related })))
    .join('\n\n');
  const otherText = others
    .map((paper) => {
      const body = [paper.title, gradeLine(grades.get(paper.id)), paper.abstract ?? 'No abstract.'];
      return inPaper(paper, body.join('\n\n'));
    })
    .join('\n\n');
  const sources = [chosenText, otherText].filter(Boolean).join('\n\n');
  const check = createChecker(material);

  /** The reply to a request, in the form of its schema. The reply has to hold `list`. */
  async function askFor(list, request) {
    const reply = await ask(request);
    if (Array.isArray(reply?.[list])) return fitSchema(request.schema, reply);
    throw unusableReply(`${request.model} returned no ${request.name.replace('_', ' ')}.`);
  }

  /** A paper that was read and has no place is named, with the reason for its grade. */
  function withForgotten(briefing) {
    const placed = new Set([...explained(briefing), ...briefing.also].map(({ id }) => id));
    const forgotten = read
      .filter(({ id }) => !placed.has(id))
      .map(({ id }) => ({ id, reason: grades.get(id).reason }));
    const ids = new Set(forgotten.map(({ id }) => id));
    const missed = [...forgotten, ...briefing.missed.filter(({ id }) => !ids.has(id))];
    return { ...briefing, missed };
  }

  async function write() {
    const prompt = await fillPrompt('daily-briefing.md', {
      reader,
      rules,
      screened: material.papers.size,
      read: chosenText || 'None today.',
      others: otherText || 'None today.',
    });
    const request = {
      model: models.writing,
      prompt,
      name: 'briefing',
      schema: BRIEFING_SCHEMA,
      replyTokens: WRITING_TOKENS,
    };
    // A reply that is no briefing is worth one more try.
    for (let tries = 1; ; tries++) {
      try {
        const briefing = tidyBriefing(await askFor('themes', request), material);
        if (read.length === 0 || explained(briefing).length > 0) return withForgotten(briefing);
        throw unusableReply(`${models.writing} explained none of the papers that were read.`);
      } catch (error) {
        if (error.code !== 'UNUSABLE_REPLY' || tries === 2) throw error;
        log(`${error.message} Trying again.`);
      }
    }
  }

  async function fix(briefing, problems) {
    const prompt = await fillPrompt('daily-fix.md', {
      reader,
      rules,
      problems: problems
        .map(({ where, field, what }) => `- ${where}${field ? `, \`${field}\`` : ''}: ${what}`)
        .join('\n'),
      briefing: plain(briefing),
      papers: sources,
    });
    const { changes } = await askFor('changes', {
      model: models.writing,
      prompt,
      name: 'changes',
      schema: CHANGES_SCHEMA,
      replyTokens: WRITING_TOKENS,
    });
    const usable = changes.filter(({ field, value }) => value.trim() || !REQUIRED.has(field));
    return withChanges(briefing, usable, material);
  }

  async function coldRead(briefing) {
    const { papers } = await askFor('papers', {
      model: models.checking,
      prompt: await fillPrompt('daily-cold-read.md', { page: pageText(briefing) }),
      name: 'cold_read',
      schema: COLD_READ_SCHEMA,
    });
    const byId = new Map(papers.map((entry) => [normalizeArxivId(entry.id), entry]));
    const shown = explained(briefing);
    if (shown.length > 0 && !shown.some(({ id }) => byId.has(id))) {
      throw unusableReply(`${models.checking} named no paper of the page.`);
    }
    return shown.flatMap(({ id }) => {
      const entry = byId.get(id);
      if (!entry) return []; // The reader forgot it, which says nothing about the text.
      const missing = READER_PARTS.filter((part) => !entry[part].trim());
      return [
        ...(missing.length > 0
          ? [{ where: id, what: `a new reader could not say its ${missing.join(', its ')}` }]
          : []),
        ...entry.lost.map((said) => ({ where: id, what: `a new reader was lost at ${said}` })),
      ];
    });
  }

  async function factCheck(briefing) {
    const { problems } = await askFor('problems', {
      model: models.checking,
      prompt: await fillPrompt('daily-fact-check.md', {
        reader,
        briefing: plain(briefing),
        papers: sources,
      }),
      name: 'fact_check',
      schema: FACT_CHECK_SCHEMA,
    });
    return problems.map(({ where, field, quote, what }) => ({
      where: placeOf(where, briefing),
      field,
      words: quote.trim(),
      what: `"${quote}" differs from its source. ${what}`,
    }));
  }

  /**
   * The two checks by models.
   *
   * @returns {Promise<{facts: Object[], lost: Object[], gaps: string[]}>}
   */
  async function review(briefing) {
    const gaps = [];
    const attempt = async (work, gap) => {
      try {
        return await work(briefing);
      } catch (error) {
        if (!isOptional(error)) throw error;
        gaps.push(gap);
        return [];
      }
    };
    // Both have to end, because a call that is still open will be billed.
    const [facts, lost] = await Promise.allSettled([
      attempt(factCheck, 'No model compared this briefing with its sources.'),
      attempt(coldRead, 'No model read this briefing as a new reader.'),
    ]);
    const failed = [facts, lost].find(({ status }) => status === 'rejected');
    if (failed) throw failed.reason;
    return { facts: facts.value, lost: lost.value, gaps };
  }

  /**
   * Corrects what the checks of code and of `review` find, until nothing is left
   * or the rounds end. What is left then is settled, or named among the gaps.
   *
   * @returns {Promise<{briefing: Object, gaps: string[]}>}
   */
  async function correct(briefing, { facts, lost, gaps }) {
    let current = briefing;
    const standing = (now) => facts.filter((fact) => stillStands(fact, briefing, now));
    let problems = [...lost, ...check(current), ...facts];
    for (let round = 0; round < FIX_ROUNDS && problems.length > 0; round++) {
      log(`${problems.length} problem(s) to correct in the briefing.`);
      try {
        current = await fix(current, problems);
      } catch (error) {
        if (!isOptional(error)) throw error;
        break;
      }
      problems = [...check(current), ...standing(current)];
    }
    const settled = settleProblems(current, check(current), material);
    // Without the quotes that were just taken out.
    const { gaps: disputed } = settleProblems(current, standing(settled.briefing), material);
    const entry = (now, id) => textsAt(now, { where: id })[1];
    const unclear = [...new Set(lost.map(({ where }) => where))].filter(
      (id) => entry(briefing, id) === entry(settled.briefing, id)
    );
    const left = [...gaps, ...settled.gaps, ...disputed];
    if (unclear.length > 0) {
      left.push(
        `A new reader could not follow all of ${unclear.map(link).join(', ')}, and the text was not changed.`
      );
    }
    return { briefing: settled.briefing, gaps: left };
  }

  return { write, review, correct };
}
