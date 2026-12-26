// Writes the two-host script of a podcast episode from a briefing and the
// papers behind it, one model call per request so that the browser never waits
// long for a reply. `step` says which:
//   plan    returns the editor's `plan`
//   script  returns a `script` from `plan`
//   edit    returns a better `script` from `draft`
// Nothing is voiced here: /api/podcast-speech does that, after
// /api/check-briefing has audited the script against the papers.

import fs from 'node:fs/promises';
import path from 'node:path';
import { checkAccessPassword } from '../../lib/auth/checkAccessPassword.js';
import { callModel } from '../../lib/llm/callModel.js';
import { sendProviderErrorResponse } from '../../lib/llm/ProviderError.js';
import { sendRefusalErrorResponse } from '../../lib/llm/RefusalError.js';
import { resolveRouteAuth } from '../../lib/llm/resolveRouteAuth.js';
import { withRetries } from '../../lib/llm/withRetries.js';
import { DEFAULT_PODCAST_LENGTH, podcastLengthInfo } from '../../lib/notebooklm/podcastLength.js';
import { renderBriefingMarkdown } from '../../lib/notebooklm/renderBriefingMarkdown.js';
import { MAX_CHAPTER_WORDS, SCRIPT_JSON_SCHEMA, wordBudget } from '../../lib/podcast/script.js';
import { cleanPodcastNotes, renderListenerNotes } from '../../lib/podcast/notes.js';
import { resolveSpeechService } from '../../lib/podcast/speechService.js';
import { renderCheckCorpus } from '../../lib/synthesis/checkCorpus.js';
import { MODEL_REGISTRY } from '../../utils/models.js';

export const config = { api: { bodyParser: { sizeLimit: '20mb' } } };

// Each step, and what it needs from the one before.
const STEPS = { plan: null, script: 'plan', edit: 'draft' };
const PROMPTS_DIR = path.join(process.cwd(), 'prompts');

function promptSlots({
  briefing,
  papers,
  date,
  length,
  profile,
  podcastNotes,
  plan,
  draft,
  problems,
}) {
  const info = podcastLengthInfo(length);
  const words = wordBudget(length);
  return {
    questions_budget: info.episodeQuestions,
    papers_budget: info.episodePapers,
    min_words: words.min,
    max_words: words.max,
    max_chapter_words: MAX_CHAPTER_WORDS,
    profile: profile?.trim() || '(The listener has not written a research profile.)',
    notes: renderListenerNotes(cleanPodcastNotes(podcastNotes)),
    briefing: renderBriefingMarkdown(briefing, { date }),
    papers: renderCheckCorpus(papers),
    plan,
    draft: JSON.stringify(draft),
    problems: renderProblems(problems),
  };
}

async function renderPrompt(name, slots) {
  const template = await fs.readFile(path.join(PROMPTS_DIR, `${name}.md`), 'utf8');
  // One pass, so text inside a paper can't fill a later slot.
  return template.replace(/\{\{(\w+)\}\}/g, (slot, key) => String(slots[key] ?? slot));
}

const renderProblems = (problems) =>
  problems?.length > 0
    ? `Code checked the draft and found problems that you have to fix as well:\n\n${problems.map((p) => `- ${p}`).join('\n')}`
    : '';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const {
    step,
    model,
    speechModel,
    password,
    length = DEFAULT_PODCAST_LENGTH,
    ...input
  } = req.body ?? {};
  const { briefing, papers } = input;

  // Only the password is accepted, as in /api/podcast-speech: an episode is
  // saved on this computer, and a caller's own key would not get that far.
  if (!checkAccessPassword(password)) return res.status(401).json({ error: 'invalid password' });
  if (!briefing || !Array.isArray(papers) || papers.length === 0) {
    return res.status(400).json({ error: 'briefing and a non-empty papers array are required' });
  }
  if (!Object.hasOwn(STEPS, String(step))) {
    return res.status(400).json({ error: `unknown step: ${step}` });
  }
  if (STEPS[step] && !input[STEPS[step]]) {
    return res.status(400).json({ error: `the ${step} step needs a ${STEPS[step]}` });
  }
  const modelCfg = MODEL_REGISTRY[model];
  if (!modelCfg) return res.status(400).json({ error: `unknown model: ${model}` });

  const provider = modelCfg.provider.toLowerCase();
  const auth = resolveRouteAuth({ password, provider });
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
  // Say that the voices are not set up before the script is paid for.
  const speech = resolveSpeechService(speechModel, password);
  if (!speech.ok) return res.status(speech.status).json({ error: speech.error });

  try {
    const slots = promptSlots({ ...input, length });
    // Every step opens with the same sources and rules, so that Anthropic
    // reads them from its cache after the first one.
    const common = `${await renderPrompt('podcast-common', slots)}\n\n`;
    const task = await renderPrompt(`podcast-${step}`, slots);
    const useCaching = provider === 'anthropic';
    const { structured, tokensIn, tokensOut, cacheCreateTok, cacheReadTok } = await withRetries(
      () =>
        callModel(
          {
            provider,
            model: modelCfg.apiId ?? model,
            prompt: useCaching ? task : common + task,
            apiKey: auth.apiKey,
            // A long script and the thinking before it pass the 16,000 default.
            maxTokens: 32_000,
            structuredOutput: {
              name: 'podcast',
              description: 'Two-host podcast',
              schema: SCRIPT_JSON_SCHEMA,
            },
            ...(useCaching ? { cachePrefix: common, cacheable: true } : {}),
          },
          auth.callMode
        )
    );
    const usage = { tokensIn, tokensOut, cacheCreateTok, cacheReadTok };
    if (step !== 'plan') return res.status(200).json({ script: structured, usage });
    if (!structured?.notes?.trim()) throw new Error('the model returned no plan for the episode');
    return res.status(200).json({ plan: structured.notes, usage });
  } catch (err) {
    console.error('[podcast-script] failed:', err);
    if (sendRefusalErrorResponse(res, err)) return undefined;
    if (sendProviderErrorResponse(res, err)) return undefined;
    return res.status(500).json({ error: err.message ?? 'script generation failed' });
  }
}
