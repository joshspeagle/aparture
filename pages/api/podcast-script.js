// Writes the two-host script of a podcast episode from a briefing and the
// papers behind it, one model call per request so that the browser never waits
// long for a reply. `step` says which:
//   plan    returns the editor's `plan`
//   script  returns a `script` from `plan`
//   edit    returns a better `script` from `draft`
// Nothing is voiced here: /api/podcast-speech does that, after
// /api/check-briefing has audited the script against the papers.

import { checkAccessPassword } from '../../lib/auth/checkAccessPassword.js';
import { openModelRequest } from '../../lib/llm/modelRequest.js';
import { unusableReply } from '../../lib/llm/ProviderError.js';
import { resolveRouteAuth } from '../../lib/llm/resolveRouteAuth.js';
import { DEFAULT_PODCAST_LENGTH } from '../../lib/notebooklm/podcastLength.js';
import { podcastPrompt } from '../../lib/podcast/prompts.js';
import { SCRIPT_JSON_SCHEMA } from '../../lib/podcast/script.js';
import { resolveSpeechService } from '../../lib/podcast/speechService.js';
import { getModel, providerKeyForModel } from '../../utils/models.js';

export const config = { api: { bodyParser: { sizeLimit: '20mb' } } };

// Each step, and what it needs from the one before.
const STEPS = { plan: null, script: 'plan', edit: 'draft' };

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
  const modelCfg = getModel(model);
  if (!modelCfg) return res.status(400).json({ error: `unknown model: ${model}` });

  const provider = providerKeyForModel(model);
  const auth = resolveRouteAuth({ password, provider });
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
  // Say that the voices are not set up before the script is paid for.
  const speech = resolveSpeechService(speechModel, password);
  if (!speech.ok) return res.status(speech.status).json({ error: speech.error });

  const { callModel, send, fail } = openModelRequest(res);
  try {
    // Every step opens with the same sources and rules, so that Anthropic
    // reads them from its cache after the first one.
    const { common, task } = await podcastPrompt(step, { ...input, length });
    const useCaching = provider === 'anthropic';
    const { structured } = await callModel(
      {
        provider,
        model: modelCfg.apiId ?? model,
        prompt: useCaching ? task : common + task,
        apiKey: auth.apiKey,
        structuredOutput: {
          name: 'podcast',
          description: 'Two-host podcast',
          schema: SCRIPT_JSON_SCHEMA,
        },
        ...(useCaching ? { cachePrefix: common, cacheable: true } : {}),
      },
      auth.callMode
    );
    if (step !== 'plan') return send(200, { script: structured });
    if (!structured?.notes?.trim()) {
      throw unusableReply(provider, 'the model returned no plan for the episode');
    }
    return send(200, { plan: structured.notes });
  } catch (err) {
    return fail(err, 'writing the podcast script failed');
  }
}
