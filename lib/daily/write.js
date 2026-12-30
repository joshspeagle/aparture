// Writes the briefing, has it checked, and has it corrected. Code checks the
// numbers, quotes, ids and lengths. One model compares the text with its sources,
// each correction included, and another reads the page without them.

import { findCitedIds, normalizeArxivId } from '../arxiv/ids.js';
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
import { tooLong, wordsOver } from './lengths.js';
import { fillPrompt, skillRules } from './skillRules.js';
import { sourceNumbers, unsourced } from './sourceChecks.js';

export const RULES = [
  'The page, from top to bottom',
  'One paper',
  'An entry that works',
  'How to explain',
  'Earlier papers',
  'Style',
];
// Twelve papers take about 8,000 tokens, and a model reasons before it writes.
export const WRITING_TOKENS = 20_000;
const FIX_ROUNDS = 2;
// A model that compares more papers with their sources in one call finds fewer errors.
// The skill shares them out in the same way (scripts/review.py).
export const PAPERS_IN_A_CHECK = 8;
// For a paper by the reader that the model wrote no line about.
export const OWN_LINE = 'You wrote this paper.';

/**
 * Calls as long as those for `count` papers will be, for the cost limit.
 * `earlierTokens` is the length of the notes on earlier papers. A call that can
 * be left out gets the money that remains, and without it the page says so.
 */
export function writingCalls(count, earlierTokens, { writing, checking }) {
  // The rules, the profile and the next papers, then notes and abstracts.
  const tokensIn = 20_000 + 3_000 * count + earlierTokens;
  const checks = Math.ceil(count / PAPERS_IN_A_CHECK);
  const aCheck = 20_000 + Math.ceil((3_000 * count + earlierTokens) / checks);
  return [
    { model: writing, tokensIn, replyTokens: WRITING_TOKENS }, // The briefing.
    { model: writing, tokensIn, replyTokens: WRITING_TOKENS }, // Its corrections.
    ...Array.from({ length: checks }, () => ({ model: checking, tokensIn: aCheck })),
    { model: checking, tokensIn: 10_000 }, // The reading as a new reader.
    { model: checking, tokensIn, canBeLeftOut: true }, // The check of the corrections.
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

const gradeLine = ({ fit, strength, reason, strengthReason }) =>
  `Fit ${fit}, Strength ${strength}. ${reason}${strengthReason ? ` Strength: ${strengthReason}` : ''}`;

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

const inPaper = (paper, body) => [paper.id, wrapPaper(`id="${paper.id}"`, body)];

/** The fields of a briefing, for a check: each place with its texts. */
function byPlace(fields) {
  const places = new Map();
  for (const { where, field, value } of fields) {
    places.set(where, { ...(places.get(where) ?? { where }), [field]: value });
  }
  return JSON.stringify([...places.values()], null, 1);
}

/** The results of all calls. Every call has to end first, because an open one will be billed. */
async function allSettled(calls) {
  const results = await Promise.allSettled(calls);
  const failed = results.find(({ status }) => status === 'rejected');
  if (failed) throw failed.reason;
  return results.map(({ value }) => value);
}

/** What a correction should shorten. A page over its minutes starts a correction, and a long text alone does not. */
const lengthProblems = (briefing, over) => {
  const what = `it is ${over} words too long, so shorten its longest entries`;
  return [...tooLong(briefing), ...(over > 0 ? [{ where: 'the whole page', what }] : [])];
};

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

// What the corrector sees of the briefing.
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
  const [before] = text.slice(0, start).match(/(?:(?![.!?]\s|\n)[\s\S])*$/);
  const from = start - before.length;
  const rest = /[.!?]$/.test(words) ? 0 : text.slice(end).search(/[.!?](?=\s|$)|\n|$/) + 1;
  return text.slice(from, end + rest).trimStart();
}

/** The mark of the paragraph that holds `words`, such as `[!opinion]`, or an empty text. */
const markOver = (words, text) =>
  text
    .split(/\n\s*\n/)
    .find((part) => part.includes(words))
    ?.match(/^\s*(\[!\w+\])/)?.[1] ?? '';

/**
 * Whether the sentence that a fact check found is still in the briefing as a
 * whole, because an added qualifier is a correction, and so is the mark of an opinion. Without that sentence in the
 * old text, whether the nearest text is as it was.
 */
function stillStands(fact, before, after) {
  const { words } = fact;
  const [old, now] = [textsAt(before, fact), textsAt(after, fact)];
  const place = words ? old.findIndex((text) => text.includes(words)) : -1;
  if (place !== -1) {
    const sentence = sentenceWith(words, old[place]);
    if (markOver(words, now[place]) !== markOver(words, old[place])) return false;
    return now[place].includes(sentence) && sentenceWith(sentence, now[place]) === sentence;
  }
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
 * @property {number} [pageMinutes]  how long the open part of the page may take
 */

/** The steps that write, correct and review a briefing from this input. */
export async function openWriter({ ask, models, reader, input, log }) {
  const { read, others, grades, related, material, pageMinutes } = input;
  const rules = await skillRules('writing.md', RULES);
  const chosen = new Map(
    read.map((paper) => inPaper(paper, describeRead(paper, { ...material, grades, related })))
  );
  const next = new Map(
    others.map((paper) => {
      const body = [
        paper.title,
        ...(paper.own ? ['By the reader.'] : []),
        gradeLine(grades.get(paper.id)),
        paper.abstract ?? 'No abstract.',
      ];
      return inPaper(paper, body.join('\n\n'));
    })
  );
  const described = new Map([...chosen, ...next]);
  const together = (texts) => [...texts.values()].join('\n\n');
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

  /** The reader's own papers come first under "Also worth knowing", and stand nowhere else. */
  function withOwn(briefing) {
    const own = others.filter((paper) => paper.own).map(({ id }) => id);
    const lineOf = (wanted) =>
      briefing.also.find(({ id }) => id === wanted) ?? { id: wanted, line: OWN_LINE };
    const withoutOwn = (entries) => entries.filter(({ id }) => !own.includes(id));
    return {
      ...briefing,
      also: [...own.map(lineOf), ...withoutOwn(briefing.also)],
      missed: withoutOwn(briefing.missed),
    };
  }

  async function write() {
    const prompt = await fillPrompt('daily-briefing.md', {
      reader,
      rules,
      screened: material.papers.size,
      read: together(chosen) || 'None today.',
      others: together(next) || 'None today.',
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
        if (read.length === 0 || explained(briefing).length > 0)
          return withOwn(withForgotten(briefing));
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
      papers: together(described),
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
      prompt: await fillPrompt('daily-cold-read.md', {
        rules: await skillRules('checking.md', ['Cold read']),
        page: pageText(briefing),
      }),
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

  /** One call that compares these fields with the notes and abstracts of these papers. */
  async function compare(briefing, fields, ids) {
    const { problems } = await askFor('problems', {
      model: models.checking,
      prompt: await fillPrompt('daily-fact-check.md', {
        reader,
        rules: await skillRules('checking.md', ['Fact check']),
        briefing: byPlace(fields),
        papers: ids.flatMap((id) => described.get(id) ?? []).join('\n\n'),
      }),
      name: 'fact_check',
      schema: FACT_CHECK_SCHEMA,
    });
    const isWrong = (field) =>
      field === 'for_reader' ? "may not belong under 'For your work'" : 'differs from its source';
    return problems.map(({ where, field, quote, what }) => ({
      where: placeOf(where, briefing),
      field,
      words: quote.trim(),
      what: `"${quote.replace(/\[!\w+\]\s*/g, '')}" ${isWrong(field)}. ${what}`,
    }));
  }

  /** The papers whose sources a text needs: its own, those of its theme or the page, and the ones it names. */
  function papersFor({ where, value }, briefing) {
    const theme = briefing.themes[Number(where.match(/^theme (\d+)$/)?.[1]) - 1];
    const own = theme
      ? theme.papers.map(({ id }) => id)
      : where === 'opening'
        ? [...chosen.keys(), ...briefing.also.map(({ id }) => id)]
        : [where];
    return [...own, ...findCitedIds(value).map(({ id }) => id)];
  }

  /** The whole briefing, in several calls when it has many papers. */
  async function factCheck(briefing) {
    const papers = explained(briefing);
    const count = Math.max(1, Math.ceil(papers.length / PAPERS_IN_A_CHECK));
    const partOf = new Map(
      papers.map(({ id }, i) => [id, Math.floor((i * count) / papers.length)])
    );
    const fields = fieldsOf(briefing).filter(({ value }) => value);
    const failed = [];
    const calls = Array.from({ length: count }, async (_, part) => {
      // The opening speaks about every paper, so each call has it, with the papers of its part.
      const isHere = (id) => (partOf.get(id) ?? count - 1) === part;
      const own = fields.filter(
        (entry) => entry.where === 'opening' || isHere(papersFor(entry, briefing)[0])
      );
      const ids = own.flatMap((entry) =>
        entry.where === 'opening' && count > 1
          ? findCitedIds(entry.value).map(({ id }) => id)
          : papersFor(entry, briefing)
      );
      try {
        return await compare(briefing, own, [...new Set(ids)]);
      } catch (error) {
        if (!isOptional(error)) throw error;
        failed.push(part);
        return [];
      }
    });
    const facts = (await allSettled(calls)).flat();
    if (failed.length === 0) return { facts, gaps: [] };
    const what = failed.length === count ? 'this briefing' : 'a part of this briefing';
    return { facts, gaps: [`No model compared ${what} with its sources.`] };
  }

  /** What a correction changed, compared with its sources once more. */
  async function checkChanges(before, briefing) {
    const old = new Map(
      fieldsOf(before).map(({ where, field, value }) => [`${where} ${field}`, value])
    );
    const changed = fieldsOf(briefing).filter(
      ({ where, field, value }) => value && value !== old.get(`${where} ${field}`)
    );
    if (changed.length === 0) return [];
    const ids = changed.flatMap((entry) => papersFor(entry, briefing));
    return compare(briefing, changed, [...new Set(ids)]);
  }

  /**
   * The checks by models.
   *
   * @returns {Promise<{facts: Object[], lost: Object[], gaps: string[]}>}
   */
  async function review(briefing) {
    const unread = { lost: [], gaps: ['No model read this briefing as a new reader.'] };
    const [compared, read] = await allSettled([
      factCheck(briefing),
      coldRead(briefing).then(
        (lost) => ({ lost, gaps: [] }),
        (error) => {
          if (!isOptional(error)) throw error;
          return unread;
        }
      ),
    ]);
    return { facts: compared.facts, lost: read.lost, gaps: [...compared.gaps, ...read.gaps] };
  }

  /**
   * Corrects what the checks of code and of `review` find, until nothing is left
   * or the rounds end. What is left then is settled, or named among the gaps.
   *
   * @param {Object} briefing
   * @param {{facts: Object[], lost: Object[], gaps: string[]}} found  what `review` returned
   * @param {Object} [options]
   * @param {(state: Object) => Promise<void>} [options.keep]  saves the state after each paid call
   * @param {Object} [options.state]  a saved state, to go on from
   * @returns {Promise<{briefing: Object, gaps: string[]}>}
   */
  async function correct(briefing, { facts, lost, gaps: before }, { keep, state } = {}) {
    // `versions` holds the briefing after each correction, and `seen` says in which one a fact was found.
    const { versions, found, gaps } = state ?? {
      versions: [briefing],
      found: facts.map((fact) => ({ ...fact, seen: 0 })),
      gaps: [...before],
    };
    let isCompared = state?.isCompared ?? true;
    const save = () => keep?.({ versions, found, gaps, isCompared });
    const standing = (now) => found.filter((fact) => stillStands(fact, versions[fact.seen], now));
    for (;;) {
      const current = versions.at(-1);
      if (!isCompared) {
        try {
          const known = new Set(standing(current).map(({ where, words }) => `${where} ${words}`));
          const added = await checkChanges(versions.at(-2), current);
          found.push(
            ...added
              .filter(({ where, words }) => !known.has(`${where} ${words}`))
              .map((fact) => ({ ...fact, seen: versions.length - 1 }))
          );
        } catch (error) {
          if (!isOptional(error)) throw error;
          gaps.push('No model compared the corrections of this briefing with its sources.');
        }
        isCompared = true;
        await save();
      }
      const problems = [
        ...(versions.length === 1 ? lost : []),
        ...check(current),
        ...standing(current),
      ];
      const over = wordsOver(current, pageMinutes);
      if (versions.length > FIX_ROUNDS || (problems.length === 0 && over === 0)) break;
      log(
        `${problems.length} problem(s) to correct in the briefing` +
          (over > 0 ? `, which has ${over} words too many.` : '.')
      );
      try {
        versions.push(await fix(current, [...problems, ...lengthProblems(current, over)]));
      } catch (error) {
        if (!isOptional(error)) throw error;
        break;
      }
      isCompared = false;
      await save();
    }
    const current = versions.at(-1);
    const settled = settleProblems(current, check(current), material);
    // Without the quotes that were just taken out.
    const { gaps: disputed } = settleProblems(current, standing(settled.briefing), material);
    const entry = (now, id) => textsAt(now, { where: id })[1];
    const unclear = [...new Set(lost.map(({ where }) => where))].filter(
      (id) => entry(briefing, id) === entry(settled.briefing, id)
    );
    const left = [...new Set([...gaps, ...settled.gaps, ...disputed])];
    if (unclear.length > 0) {
      left.push(
        `A new reader could not follow all of ${unclear.map(link).join(', ')}, and the text was not changed.`
      );
    }
    return { briefing: settled.briefing, gaps: left };
  }

  return { write, review, correct };
}
