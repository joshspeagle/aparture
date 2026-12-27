// After a briefing is written, one change to the profile or the rules that the
// reader's reactions ask for, or one question. The page shows it, and nothing
// changes until the reader accepts. The rules are the skill's (rules/memory.md).

import path from 'node:path';
import { isAbortError } from '../abort.js';
import { shiftIsoDate } from '../arxiv/window.js';
import { edited } from '../memory/edits.js';
import { finishedRuns, readObject, readReactions } from '../memory/folder.js';
import { standingReactions } from '../memory/papers.js';
import { EDITABLE_FILES, readEditable } from '../memory/reader.js';
import { MAX_NOTES_PER_SCOPE, NOTE_LABELS } from '../profile/editorialNotes.js';
import { fitSchema, list, object, text } from './briefing.js';
import { fillPrompt } from './skillRules.js';

const DAYS = 90;
const MIN_REACTIONS = 3;
const MIN_BRIEFINGS = 2;
const HEADINGS = Object.values(NOTE_LABELS);

const SCHEMA = object({
  edit: object({
    file: text,
    section: text,
    find: text,
    replace: text,
    why: text,
    papers: list(text),
  }),
  question: object({ text, options: list(text) }),
});

const oneLine = (value) => value.replace(/\s+/g, ' ').trim();
const dayOf = ({ at }) => at.slice(0, 10);

const DESCRIBE = {
  star: () => 'starred it',
  dismiss: ({ text: reason }) => (reason ? `skipped it: "${oneLine(reason)}"` : 'skipped it'),
  'already-knew': () => 'already knew it',
  comment: (reaction) => `wrote "${oneLine(reaction.text)}"`,
  'verdict-change': ({ from, to }) => `changed its verdict from ${from ?? 'none'} to ${to}`,
};

/** The reactions to papers and to whole briefings, as lines for the prompt. */
function describeReactions(reactions, titles) {
  const papers = [...standingReactions(reactions)].map(([id, marks]) => {
    const said = marks.map((mark) => `${dayOf(mark)} ${DESCRIBE[mark.type](mark)}`).join(', ');
    return `- ${id} ${titles.get(id) ?? ''}: ${said}`;
  });
  const others = reactions
    .filter(({ id, type }) => !id && type === 'comment')
    .map(
      (comment) =>
        `- On ${comment.about ?? 'a whole briefing'}, ${dayOf(comment)}: "${oneLine(comment.text)}"`
    );
  const answers = reactions
    .filter(({ type }) => type === 'answer')
    .map(({ question, answer }) => `- Asked "${question}", they answered "${answer}"`);
  return [...papers, ...others, ...answers].join('\n');
}

/** What the briefings since `since` proposed, and what the reader said to it. */
async function earlierProposals(dir, since, reactions) {
  const found = [];
  for (const run of (await finishedRuns(dir)).filter((id) => id.slice(0, 10) >= since)) {
    const { edit, question } =
      (await readObject(path.join(dir, 'runs', run, 'briefing.json'))) ?? {};
    if (edit?.replace) {
      const { decision } =
        reactions.filter((event) => event.run === run && event.decision).at(-1) ?? {};
      found.push({ words: edit.replace.trim(), decision: decision ?? 'no answer', run });
    }
    if (question?.text) found.push({ words: question.text, decision: 'a question', run });
  }
  // Changes that the reader answered in the skill's chat belong to no briefing.
  for (const event of reactions) {
    if (event.proposal === 'chat' && event.text && dayOf(event) >= since) {
      found.push({ words: event.text.trim(), decision: event.decision, run: dayOf(event) });
    }
  }
  return found;
}

/**
 * Whether a call is worth its cost: the reader reacted since the last briefing, and
 * either wrote something or marked enough papers to see a pattern in.
 */
function isEnough(reactions, lastRun) {
  const marks = [...standingReactions(reactions).values()].flat();
  const telling = [
    ...marks,
    ...reactions.filter(({ id, type }) => (!id && type === 'comment') || type === 'answer'),
  ];
  const briefings = new Set(telling.map((reaction) => reaction.run ?? dayOf(reaction)));
  return (
    telling.some((reaction) => dayOf(reaction) >= (lastRun ?? '').slice(0, 10)) &&
    (telling.some((reaction) => reaction.text || reaction.type === 'answer') ||
      (telling.length >= MIN_REACTIONS && briefings.size >= MIN_BRIEFINGS))
  );
}

const withoutBullet = (rule) => rule.replace(/^[-*]\s+/, '');

/** The edit as the page and FORMAT.md take it, or null when it cannot be made. */
function settleEdit({ file, section, find, replace, why, papers }, texts, declined) {
  const isRule = file === 'learned.md';
  if (!EDITABLE_FILES.includes(file) || !replace.trim() || !why.trim()) return null;
  const isNew = !find.trim();
  const heading = HEADINGS.find((label) => label.toLowerCase() === section.trim().toLowerCase());
  const words = isRule ? withoutBullet(oneLine(replace)) : replace.trim();
  const edit = {
    file,
    // A changed rule keeps the hyphen and the line end that the file has.
    find: isRule ? withoutBullet(find.trim()) : find.trim(),
    ...(isRule && isNew && { section: heading }),
    replace: isRule && isNew ? `- ${words}` : words,
    why: why.trim(),
    papers,
  };
  if ((isRule && isNew && !heading) || declined.has(words)) return null;
  try {
    const after = edited(texts[file], edit);
    const rules = after.split(/^(?=## )/m).map((part) => part.match(/^\s*[-*]\s+/gm)?.length ?? 0);
    return isRule && Math.max(...rules) > MAX_NOTES_PER_SCOPE ? null : edit;
  } catch {
    return null; // Its text to replace is not in the file, or the file has it already.
  }
}

function settleQuestion({ text: words, options }) {
  const answers = [...new Set(options.map(oneLine))].filter(Boolean);
  if (!words.trim() || answers.length < 2 || answers.length > 4) return null;
  return { text: oneLine(words), options: answers };
}

/**
 * @param {Object} input
 * @param {string} input.memoryDir
 * @param {string} input.day  the day of the briefing
 * @param {{id: string, title: string}[]} input.remembered  see `rememberedPapers`
 * @param {() => Promise<{names: Object, ask: Function}>} input.models
 * @param {(line: string) => void} input.log
 * @returns {Promise<{edit: Object | null, question: Object | null}>}
 */
export async function suggestChange({ memoryDir, day, remembered, models, log }) {
  const nothing = { edit: null, question: null };
  const since = shiftIsoDate(day, -DAYS);
  const all = await readReactions(memoryDir);
  const reactions = all.filter((reaction) => dayOf(reaction) >= since);
  const lastRun = (await finishedRuns(memoryDir)).at(-1);
  if (!isEnough(reactions, lastRun)) return nothing;

  // The briefing is written and paid for, so only the reader's own stop ends the run here.
  try {
    const texts = Object.fromEntries(
      await Promise.all(
        EDITABLE_FILES.map(async (name) => [name, await readEditable(memoryDir, name)])
      )
    );
    const proposals = await earlierProposals(memoryDir, since, all);
    const declined = new Set(
      proposals
        .filter(({ decision }) => decision === 'decline')
        .map(({ words }) => withoutBullet(words))
    );
    const titles = new Map(remembered.map(({ id, title }) => [id, title]));
    const { names, ask } = await models();
    const reply = await ask({
      model: names.writing,
      prompt: await fillPrompt('daily-suggest.md', {
        profile: texts['profile.md'].trim(),
        rules: texts['learned.md'].trim(),
        reactions: describeReactions(reactions, titles),
        proposals:
          proposals
            .map(({ words, decision, run }) => `- ${run}, ${decision}: ${words}`)
            .join('\n') || 'None.',
      }),
      name: 'suggestion',
      schema: SCHEMA,
    });
    const { edit, question } = fitSchema(SCHEMA, reply);
    const change = settleEdit(edit, texts, declined);
    return { edit: change, question: change ? null : settleQuestion(question) };
  } catch (error) {
    if (isAbortError(error)) throw error;
    log(`No change to the profile is proposed. ${error.message}`);
    return nothing;
  }
}
