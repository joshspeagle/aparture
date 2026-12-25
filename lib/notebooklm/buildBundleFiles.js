// Builds the files of a podcast bundle: the briefing, the discussion guide,
// one report per paper, the focus prompt, and the upload instructions. The
// guide is the only LLM call; everything else is pure.
//
// The briefing and the per-paper reports are separate sources, so Gemini
// Notebook has the ground truth without the guide having to restate it.
// Server-only.

import fs from 'node:fs';
import path from 'node:path';
import { callModel } from '../llm/callModel.js';
import { cleanPodcastNotes } from '../podcast/notes.js';
import { buildFocusPrompt } from './buildFocusPrompt.js';
import { instructionsMd } from './instructions.js';
import { podcastLengthInfo } from './podcastLength.js';
import { renderBriefingMarkdown } from './renderBriefingMarkdown.js';
import { renderPaperReport } from './renderPaperReport.js';

const GUIDE_PROMPT_PATH = path.join(process.cwd(), 'prompts/notebooklm-discussion-guide.md');

function renderGuidePrompt(template, { themes, papers, length, date }) {
  return template
    .replaceAll('{{themes}}', () => JSON.stringify(themes, null, 2))
    .replaceAll('{{papers}}', () => JSON.stringify(papers, null, 2))
    .replaceAll('{{length}}', () => `${length.label} (about ${length.range})`)
    .replaceAll('{{date}}', () => date);
}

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
 * @param {Object[]} input.papers           Papers with their deep analyses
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
  podcastDuration,
  podcastNotes,
  date,
  provider,
  model,
  apiKey,
  callMode,
}) {
  const length = podcastLengthInfo(podcastDuration);
  const template = fs.readFileSync(GUIDE_PROMPT_PATH, 'utf8');
  const guidePrompt = renderGuidePrompt(template, {
    themes: briefing.themes ?? [],
    papers: (briefing.papers ?? []).map((p, i) => ({
      index: i + 1,
      arxivId: p.arxivId,
      title: p.title,
      score: p.score,
    })),
    length,
    date,
  });

  // The stable cache prefix is the template text before the first variable
  // placeholder ({{themes}}). The variable tail is the rendered themes/papers content.
  const firstSlotIdx = template.indexOf('{{themes}}');
  const cachePrefix = firstSlotIdx >= 0 ? template.slice(0, firstSlotIdx) : '';

  // APARTURE_TEST_PROMPT_OVERRIDE replaces the full prompt for fixture-based
  // tests. When active (or in fixture mode), disable caching so the fixture
  // hash keys only on {provider, model, prompt, apiKey} — a stable value.
  const promptOverride = process.env.APARTURE_TEST_PROMPT_OVERRIDE;
  const isFixture = callMode.mode === 'fixture';
  const useCaching = provider === 'anthropic' && !promptOverride && !isFixture;

  const llmResponse = await callModel(
    {
      provider,
      model,
      prompt: useCaching ? guidePrompt.slice(cachePrefix.length) : (promptOverride ?? guidePrompt),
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
    'focus-prompt.txt': buildFocusPrompt(briefing, length.id, {
      notes: cleanPodcastNotes(podcastNotes),
    }),
  };
  papers.forEach((p, i) => {
    const { filename, content } = renderPaperReport(p, i + 1);
    files[filename] = content;
  });
  return files;
}
