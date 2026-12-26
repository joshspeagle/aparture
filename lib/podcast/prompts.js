// The prompts behind both kinds of podcast. What an episode is, how it is
// planned, and how it is written stand in the agent skill's podcast/ folder,
// so that the skill and the app work from the same text. The files in prompts/
// add what only the app has: its sources and the form of its replies.
// Server-only.

import fs from 'node:fs/promises';
import path from 'node:path';
import { renderTemplate } from '../llm/renderTemplate.js';
import { MAX_CHAPTER_WORDS, podcastLengthInfo, wordBudget } from '../notebooklm/podcastLength.js';
import { renderBriefingMarkdown } from '../notebooklm/renderBriefingMarkdown.js';
import { renderCheckCorpus } from '../synthesis/checkCorpus.js';
import { cleanPodcastNotes, renderListenerNotes, renderListenerProfile } from './notes.js';

const PROMPTS_DIR = path.join(process.cwd(), 'prompts');
const SHARED_DIR = path.join(process.cwd(), '.claude/skills/aparture/podcast');

// Each task: the app's own prompt, and the skill's text that it holds.
const TASKS = {
  guide: ['notebooklm-discussion-guide.md', 'plan.md'],
  guideCheck: ['notebooklm-guide-check.md', 'plan-check.md'],
  plan: ['podcast-plan.md', 'plan.md'],
  script: ['podcast-script.md', 'script.md'],
  edit: ['podcast-edit.md', 'edit.md'],
};

async function fill(file, slots) {
  return renderTemplate(await fs.readFile(file, 'utf8'), slots).trim();
}

/** A file of the skill's podcast/ folder, for an episode of this length. */
export function sharedText(name, length, notes = []) {
  const { min, max } = wordBudget(length);
  return fill(path.join(SHARED_DIR, name), {
    ...podcastLengthInfo(length),
    minWords: min.toLocaleString('en-US'),
    maxWords: max.toLocaleString('en-US'),
    maxChapterWords: MAX_CHAPTER_WORDS,
    notes: renderListenerNotes(notes),
  });
}

const renderProblems = (problems) =>
  problems?.length > 0
    ? `Code checked the draft and found problems that you have to fix as well:\n\n${problems.map((p) => `- ${p}`).join('\n')}`
    : '';

/**
 * The prompt for one task, in two parts. `common` holds the sources and the
 * rules and is the same for every task on one briefing, so that a provider can
 * cache it.
 *
 * @param {keyof TASKS} name
 * @param {Object} input
 * @param {Object} input.briefing
 * @param {Object[]} input.papers  as mapFinalRankingToBriefingPapers returns
 *   them, with their `authors`
 * @param {string} input.date
 * @param {string|number} input.length  length preset id (or an old minute count)
 * @param {string} [input.profile]
 * @param {string[]} [input.podcastNotes]  unchecked
 * @param {string} [input.plan]  for `script` and `guideCheck`
 * @param {Object} [input.draft]  for `edit`
 * @param {string[]} [input.problems]  for `edit`
 * @returns {Promise<{ common: string, task: string }>}
 */
export async function podcastPrompt(name, input) {
  const { briefing, papers, date, length, profile, podcastNotes, plan, draft, problems } = input;
  const [own, shared] = TASKS[name];
  const common = await fill(path.join(PROMPTS_DIR, 'podcast-common.md'), {
    briefing: renderBriefingMarkdown(briefing, { date }),
    papers: renderCheckCorpus(papers),
    profile: renderListenerProfile(profile),
    format: await sharedText('format.md', length),
    notes: renderListenerNotes(cleanPodcastNotes(podcastNotes)),
  });
  const task = await fill(path.join(PROMPTS_DIR, own), {
    task: await sharedText(shared, length),
    date,
    plan,
    draft: JSON.stringify(draft),
    sounds: await fill(path.join(PROMPTS_DIR, 'podcast-sounds.md'), {}),
    problems: renderProblems(problems),
  });
  return { common: `${common}\n\n`, task };
}
