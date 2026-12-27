// Streams the podcast bundle as a ZIP for the user to upload to Gemini
// Notebook. lib/notebooklm/buildBundleFiles.js builds the files, and
// /api/send-to-notebook adds the same ones through Google's API.

import { isIsoDate, localDateStr } from '../../lib/dates.js';
import { sendProviderErrorResponse } from '../../lib/llm/ProviderError.js';
import { sendRefusalErrorResponse } from '../../lib/llm/RefusalError.js';
import { checkRoutePassword, resolveRouteAuth } from '../../lib/llm/resolveRouteAuth.js';
import { getModel } from '../../utils/models.js';
import { buildBundleFiles } from '../../lib/notebooklm/buildBundleFiles.js';
import { bundleZip } from '../../lib/notebooklm/bundleZip.js';
import { DEFAULT_PODCAST_LENGTH } from '../../lib/notebooklm/podcastLength.js';

export const config = { api: { bodyParser: { sizeLimit: '20mb' } } };

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const {
    briefing,
    papers = [],
    profile,
    // A length preset id.
    podcastDuration = DEFAULT_PODCAST_LENGTH,
    podcastNotes = [],
    notebookLMModel,
    provider,
    password,
    apiKey: clientApiKey,
    date,
    callModelMode,
  } = req.body ?? {};

  // Auth gate first: validate password (if supplied) before any body
  // checks so a wrong password reliably returns 401, not 400.
  // `validateWhenPresent` keeps this route's strict contract: any supplied
  // password must be valid, even alongside a client apiKey.
  const gate = checkRoutePassword(
    { apiKey: clientApiKey, password },
    { validateWhenPresent: true }
  );
  if (!gate.ok) {
    return res.status(gate.status).json({ error: gate.error });
  }
  if (!briefing) {
    return res.status(400).json({ error: 'briefing is required' });
  }
  if (!Array.isArray(papers) || papers.length === 0) {
    return res.status(400).json({ error: 'papers array is required' });
  }

  const runDate = date ?? localDateStr();
  if (!isIsoDate(runDate)) {
    return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
  }

  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.on?.('close', onClose);

  try {
    const modelCfg = getModel(notebookLMModel);
    if (!modelCfg) {
      return res.status(400).json({ error: `unknown notebookLMModel: ${notebookLMModel}` });
    }
    const resolvedProvider = (provider ?? modelCfg.provider ?? 'Google').toLowerCase();

    // Resolve API key: client-supplied key, or the env-var key for the
    // resolved provider via password auth. Fixture mode bypasses the live
    // API, so no key is required there (see resolveRouteAuth).
    const auth = resolveRouteAuth({
      apiKey: clientApiKey,
      password,
      provider: resolvedProvider,
      callModelMode,
    });
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error });
    }
    const { apiKey, callMode } = auth;

    // Resolve user-facing model ID to the provider's apiId, which
    // callModel sends to the provider.
    const modelApiId = modelCfg.apiId ?? notebookLMModel;

    const { files, checkError } = await buildBundleFiles({
      briefing,
      papers,
      profile,
      podcastDuration,
      podcastNotes,
      date: runDate,
      provider: resolvedProvider,
      model: modelApiId,
      apiKey,
      callMode,
      signal: controller.signal,
    });

    const zipBuf = await bundleZip(files);

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="aparture-notebooklm-${runDate}.zip"`
    );
    // The reply is the file itself, so the card learns this from a header.
    if (checkError) res.setHeader('X-Aparture-Check-Error', encodeURIComponent(checkError));
    return res.status(200).send(zipBuf);
  } catch (err) {
    if (controller.signal.aborted) return undefined;
    console.error('[notebooklm] generation failed:', err);
    if (sendRefusalErrorResponse(res, err)) return;
    if (sendProviderErrorResponse(res, err)) return;
    return res.status(500).json({ error: err.message ?? 'generation failed' });
  } finally {
    res.off?.('close', onClose);
  }
}
