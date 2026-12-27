// Builds the files of a podcast bundle: the briefing, the discussion guide,
// one report per paper, the focus prompt, and the upload instructions. The
// guide takes two LLM calls; everything else is pure.
//
// The guide is the plan that Aparture's own episodes start from, so both kinds
// of podcast have one format. Nothing checks what the notebook's hosts say, so
// the second call checks the plan against the reports.
// Server-only.

import { isAbortError } from '../abort.js';
import { findCitedIds, normalizeArxivId } from '../arxiv/ids.js';
import { callModel } from '../llm/callModel.js';
import { unusableReply } from '../llm/ProviderError.js';
import { cleanPodcastNotes } from '../podcast/notes.js';
import { podcastPrompt, sharedText } from '../podcast/prompts.js';
import { renderBriefingMarkdown } from './renderBriefingMarkdown.js';
import { renderPaperReport } from './renderPaperReport.js';

// Strip a leading/trailing code fence if the LLM wrapped its output in
// triple-backticks. NotebookLM treats the whole file as a code block in
// that case, which prevents the source from being parsed as text.
export function stripCodeFence(text) {
  const trimmed = text.trim();
  const fenceOpen = /^```(?:markdown|md)?\s*\n/;
  const fenceClose = /\n```\s*$/;
  if (fenceOpen.test(trimmed) && fenceClose.test(trimmed)) {
    return trimmed.replace(fenceOpen, '').replace(fenceClose, '').trim() + '\n';
  }
  return text;
}

// The reader's comments on a paper are private remarks, and the hosts could
// read out whatever the guide makes of them.
const withoutComments = (paper) =>
  paper.engagement ? { ...paper, engagement: { ...paper.engagement, comments: undefined } } : paper;

// Why a checker's reply can't replace the plan, or null. A model may answer
// with a remark, a list of corrections, or the corrected part alone.
function problemWith(checked, plan, known) {
  const headings = (text) => text.match(/^#/gm)?.length ?? 0;
  const papersIn = (text) => findCitedIds(text).flatMap((c) => (c.kind === 'arxiv' ? c.id : []));
  const [before, after] = [papersIn(plan), papersIn(checked)];
  const whole =
    checked.startsWith('#') &&
    headings(checked) >= headings(plan) &&
    checked.length > 0.6 * plan.length &&
    before.every((id) => !known.has(id) || after.includes(id));
  if (!whole) return 'the reply was not the whole plan';
  const added = after.find((id) => !known.has(id) && !before.includes(id));
  return added ? `the reply added ${added}, which is not in the briefing` : null;
}

/**
 * @param {Object} input
 * @param {Object} input.briefing
 * @param {Object[]} input.papers           The briefing's papers as
 *   lib/daily/podcastInput.js returns them
 * @param {string} [input.profile]          The listener's research profile
 * @param {string} input.podcastDuration Length preset id
 * @param {string[]} input.podcastNotes     The listener's notes, unchecked
 * @param {string} input.date
 * @param {string} input.provider           Provider of the guide's model
 * @param {string} input.model              That model's API id
 * @param {string} [input.apiKey]
 * @param {Object} input.callMode           callModel options
 * @returns {Promise<{ files: Object<string, string>, checkError: string|null }>}
 *   bundle paths mapped to their text, and why the plan could not be checked
 */
export async function buildBundleFiles({
  briefing,
  papers,
  profile,
  podcastDuration: length,
  podcastNotes,
  date,
  provider,
  model,
  apiKey,
  callMode,
  signal,
}) {
  const reports = new Map(papers.map((p) => [p.arxivId, p]));
  const covered = briefing.papers ?? [];
  if (!covered.some((p) => reports.has(p.arxivId))) {
    throw new Error(
      'No paper of this briefing came with its report. Reload the page, and make the podcast again.'
    );
  }

  const input = {
    briefing,
    papers: papers.map(withoutComments),
    date,
    length,
    profile,
    podcastNotes,
  };
  const ask = async (name, more) => {
    signal?.throwIfAborted();
    const { common, task } = await podcastPrompt(name, { ...input, ...more });
    // APARTURE_TEST_PROMPT_OVERRIDE gives a fixture a stable key.
    const promptOverride = process.env.APARTURE_TEST_PROMPT_OVERRIDE;
    const useCaching = provider === 'anthropic' && !promptOverride && callMode.mode !== 'fixture';
    const { text } = await callModel(
      {
        provider,
        model,
        prompt: useCaching ? task : (promptOverride ?? common + task),
        apiKey,
        ...(useCaching ? { cachePrefix: common, cacheable: true } : {}),
      },
      signal ? { ...callMode, signal } : callMode
    );
    return stripCodeFence(text ?? '').trim();
  };
  const plan = await ask('guide');
  if (!plan) throw unusableReply(provider, 'the model returned no plan for the episode');
  signal?.throwIfAborted();
  let guide = plan;
  let checkError = null;
  try {
    guide = await ask('guideCheck', { plan });
    const known = new Set(covered.map((p) => normalizeArxivId(p.arxivId)));
    const problem = problemWith(guide, plan, known);
    if (problem) throw new Error(problem);
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw err;
    // The plan is paid for and can be used, so the reader decides.
    console.error('[notebooklm] the plan could not be checked:', err);
    checkError = err.message;
    guide = plan;
  }
  const unchecked = checkError
    ? `The plan of this episode, \`discussion-guide.md\`, was not checked against the papers (${checkError}). Read it before you use it.\n\n`
    : '';

  const files = {
    'INSTRUCTIONS.md': `${unchecked}${await sharedText('instructions.md', length)}\n`,
    'briefing.md': renderBriefingMarkdown(briefing, { date }),
    'discussion-guide.md': `${guide}\n`,
    'focus-prompt.txt': `${await sharedText('focus-prompt.txt', length, cleanPodcastNotes(podcastNotes))}\n`,
  };
  // Numbered as in the briefing. A paper without its report is left out.
  covered.forEach(({ arxivId }, i) => {
    if (!reports.has(arxivId)) return;
    const { filename, content } = renderPaperReport(reports.get(arxivId), i + 1);
    files[filename] = content;
  });
  return { files, checkError };
}
