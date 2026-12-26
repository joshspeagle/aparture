// Builds the files of a podcast bundle: the briefing, the discussion guide,
// one report per paper, the focus prompt, and the upload instructions. The
// guide is the only LLM call; everything else is pure.
//
// The briefing and the per-paper reports are separate sources, so Gemini
// Notebook has the ground truth without the guide having to restate it.
// Server-only.

import fs from 'node:fs';
import path from 'node:path';
import { readStatusOf } from '../analyzer/composeFullReport.js';
import { callModel } from '../llm/callModel.js';
import { renderTemplate } from '../llm/renderTemplate.js';
import { cleanPodcastNotes, renderListenerNotes, renderListenerProfile } from '../podcast/notes.js';
import { buildFocusPrompt } from './buildFocusPrompt.js';
import { instructionsMd } from './instructions.js';
import { podcastLengthInfo } from './podcastLength.js';
import { renderBriefingMarkdown } from './renderBriefingMarkdown.js';
import { renderPaperReport } from './renderPaperReport.js';

const GUIDE_PROMPT_PATH = path.join(process.cwd(), 'prompts/notebooklm-discussion-guide.md');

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

/**
 * @param {Object} input
 * @param {Object} input.briefing
 * @param {Object[]} input.papers           Papers with their deep analyses, and the
 *   listener's `engagement` with each ({ starred, dismissed })
 * @param {string} [input.profile]        The listener's research profile
 * @param {string|number} input.podcastDuration Length preset id (or an old minute count)
 * @param {string[]} input.podcastNotes     The listener's notes, unchecked
 * @param {string} input.date
 * @param {string} input.provider           Provider of the guide's model
 * @param {string} input.model              That model's API id
 * @param {string} [input.apiKey]
 * @param {Object} input.callMode           callModel options
 * @returns {Promise<Object<string, string>>} bundle paths mapped to their text
 */
export async function buildBundleFiles({
  briefing,
  papers,
  profile,
  podcastDuration,
  podcastNotes,
  date,
  provider,
  model,
  apiKey,
  callMode,
}) {
  const length = podcastLengthInfo(podcastDuration);
  const covered = briefing.papers ?? [];
  const notes = cleanPodcastNotes(podcastNotes);
  const reports = new Map(papers.map((p) => [p.arxivId ?? p.id, p]));
  const slots = {
    profile: renderListenerProfile(profile),
    notes: renderListenerNotes(notes),
    executive_summary: briefing.executiveSummary ?? '',
    themes: JSON.stringify(briefing.themes ?? [], null, 2),
    papers: JSON.stringify(
      covered.map((p, i) => {
        const report = reports.get(p.arxivId);
        return {
          index: i + 1,
          arxivId: p.arxivId,
          title: p.title,
          score: p.score,
          read: readStatusOf(report),
          pitch: p.onelinePitch,
          whyItMatters: p.whyMatters,
          // Only the marks that are set; the reader's comments stay out.
          starred: report?.engagement?.starred || undefined,
          dismissed: report?.engagement?.dismissed || undefined,
        };
      }),
      null,
      2
    ),
    length: `${length.label} (about ${length.range})`,
    date,
  };
  // The rules, the notes, and the profile are the same for every briefing, so
  // they are the part that a provider can cache.
  const template = fs.readFileSync(GUIDE_PROMPT_PATH, 'utf8');
  const stable = Math.max(template.indexOf('{{executive_summary}}'), 0);
  const cachePrefix = renderTemplate(template.slice(0, stable), slots);
  const prompt = renderTemplate(template.slice(stable), slots);

  // APARTURE_TEST_PROMPT_OVERRIDE replaces the full prompt for fixture-based
  // tests. When active (or in fixture mode), disable caching so the fixture
  // hash keys only on {provider, model, prompt, apiKey} — a stable value.
  const promptOverride = process.env.APARTURE_TEST_PROMPT_OVERRIDE;
  const isFixture = callMode.mode === 'fixture';
  const useCaching = provider === 'anthropic' && cachePrefix && !promptOverride && !isFixture;

  const llmResponse = await callModel(
    {
      provider,
      model,
      prompt: useCaching ? prompt : (promptOverride ?? cachePrefix + prompt),
      apiKey,
      ...(useCaching ? { cachePrefix, cacheable: true } : {}),
    },
    callMode
  );
  const rawGuide = llmResponse.text ?? llmResponse.response?.text ?? '';

  const files = {
    'INSTRUCTIONS.md': instructionsMd(length),
    'briefing.md': renderBriefingMarkdown(briefing, { date }),
    'discussion-guide.md': stripCodeFence(rawGuide),
    'focus-prompt.txt': buildFocusPrompt(length.id, { notes }),
  };
  // [P#] is a paper's place in the briefing, here as in briefing.md and the
  // guide's prompt. A report without a place there is left out.
  covered.forEach(({ arxivId }, i) => {
    if (!reports.has(arxivId)) return;
    const { filename, content } = renderPaperReport(reports.get(arxivId), i + 1);
    files[filename] = content;
  });
  return files;
}
