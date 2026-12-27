// Builds the podcast bundle's files and adds them to a new Gemini Notebook
// through Google's API. The reader still starts the Audio Overview there, so
// the reply carries the focus prompt to paste.

import { checkAccessPassword } from '../../lib/auth/checkAccessPassword.js';
import { isIsoDate, localDateStr } from '../../lib/dates.js';
import { sendProviderErrorResponse } from '../../lib/llm/ProviderError.js';
import { sendRefusalErrorResponse } from '../../lib/llm/RefusalError.js';
import { resolveRouteAuth } from '../../lib/llm/resolveRouteAuth.js';
import { buildBundleFiles } from '../../lib/notebooklm/buildBundleFiles.js';
import {
  getNotebookCredentials,
  NotebookSetupError,
} from '../../lib/notebooklm/googleCredentials.js';
import { createNotebookClient, fillNotebook } from '../../lib/notebooklm/notebookApi.js';
import { podcastLengthInfo } from '../../lib/notebooklm/podcastLength.js';
import { getModel, providerKeyForModel } from '../../utils/models.js';

export const config = { api: { bodyParser: { sizeLimit: '20mb' } } };

// The two files that are for the reader and not for the notebook.
const NOT_SOURCES = new Set(['INSTRUCTIONS.md', 'focus-prompt.txt']);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const {
    briefing,
    papers,
    profile,
    podcastDuration,
    podcastNotes,
    notebookLMModel: model,
    date,
    password,
  } = req.body ?? {};
  const runDate = date ?? localDateStr();

  // This route acts in the Google account signed in on this computer, so it
  // always needs the password; an API key of the caller's own is not enough.
  if (!checkAccessPassword(password)) return res.status(401).json({ error: 'invalid password' });
  if (!briefing || !Array.isArray(papers) || papers.length === 0) {
    return res.status(400).json({ error: 'briefing and a non-empty papers array are required' });
  }
  if (!isIsoDate(runDate)) {
    return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
  }
  const modelCfg = getModel(model);
  if (!modelCfg) return res.status(400).json({ error: `unknown model: ${model}` });
  const provider = providerKeyForModel(model);
  const auth = resolveRouteAuth({ password, provider });
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.on?.('close', onClose);

  try {
    // Sign-in problems surface before the discussion guide is paid for.
    const credentials = await getNotebookCredentials({ signal: controller.signal });
    const { files, checkError } = await buildBundleFiles({
      briefing,
      papers,
      profile,
      podcastDuration,
      podcastNotes,
      date: runDate,
      provider,
      model: modelCfg.apiId ?? model,
      apiKey: auth.apiKey,
      callMode: auth.callMode,
      signal: controller.signal,
    });
    const title = `Aparture briefing, ${runDate}`;
    const sources = await fillNotebook(
      createNotebookClient({ ...credentials, signal: controller.signal }),
      {
        title,
        files: Object.fromEntries(Object.entries(files).filter(([name]) => !NOT_SOURCES.has(name))),
      }
    );
    return res.status(200).json({
      title,
      sources,
      checkError,
      focusPrompt: files['focus-prompt.txt'],
      notebookOption: podcastLengthInfo(podcastDuration).notebookOption,
    });
  } catch (err) {
    if (controller.signal.aborted) return undefined;
    if (err instanceof NotebookSetupError) {
      return res.status(400).json({ code: 'NOTEBOOK_SETUP', error: err.message });
    }
    console.error('[send-to-notebook] failed:', err);
    if (sendRefusalErrorResponse(res, err)) return undefined;
    if (sendProviderErrorResponse(res, err)) return undefined;
    return res.status(500).json({ error: err.message ?? 'sending to Gemini Notebook failed' });
  } finally {
    res.off?.('close', onClose);
  }
}
