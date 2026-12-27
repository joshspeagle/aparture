// Browser side of an episode: write the script, audit its claims, save both,
// then voice it chapter by chapter. Each step is a separate call so the caller
// can stop between the cheap text steps and the voices.

import { isAbortError, throwIfAborted } from '../abort.js';
import { parseRouteError } from '../analyzer/RateLimitError.js';
import { postToRoute } from '../analyzer/postToRoute.js';
import { callWithRetries } from '../analyzer/rateLimit.js';
import { encodePasswordHeader } from '../auth/passwordHeader.js';
import { providerKeyForModel } from '../../utils/models.js';
import { SPEECH_MODELS } from '../../utils/speechModels.js';
import { scriptAsBriefing, validateScript } from './script.js';

export async function send(url, body, { method = 'POST', provider = 'google', signal } = {}) {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) await parseRouteError(response, provider);
  return response;
}

const sendJson = async (...args) => (await send(...args)).json();

const retrying = (send, provider, signal) =>
  callWithRetries(send, { provider: () => provider, maxRetries: 3, signal });

const episodeUrl = (id) => `/api/episodes/${encodeURIComponent(id)}`;

/**
 * Plan, write, and edit a script. An edit that fails, or that a voice can't
 * read, must not lose an earlier version that could be voiced.
 *
 * @param {(step: string, input?: Object) => Promise<Object>} ask one request
 * @param {(raw: unknown) => Object} check validateScript for this briefing
 */
async function writeScript(ask, check, onStatus, signal) {
  throwIfAborted(signal);
  onStatus('Planning the episode…');
  const { plan } = await ask('plan');

  throwIfAborted(signal);
  onStatus('Writing the script…');
  const versionOf = ({ script: raw }) => {
    const { script, errors, warnings, lengthNote } = check(raw);
    return {
      raw,
      script,
      errors,
      lengthNote,
      problems: [...errors, ...warnings, lengthNote].filter(Boolean),
    };
  };
  const versions = [versionOf(await ask('script', { plan }))]; // newest first
  let failure = null;
  try {
    for (const pass of [1, 2]) {
      throwIfAborted(signal);
      const [{ raw, problems }] = versions;
      if (pass === 2 && problems.length === 0) break;
      onStatus(pass === 1 ? 'Editing the script…' : 'Fixing the script…');
      // An earlier edit's list of problems is about the version before it.
      const draft = { ...raw, notes: undefined };
      versions.unshift(versionOf(await ask('edit', { draft, problems })));
    }
  } catch (err) {
    if (isAbortError(err) || signal?.aborted) throw err;
    failure = err;
  }
  const best =
    versions.find((v) => v.problems.length === 0) ?? versions.find((v) => v.errors.length === 0);
  if (!best) throw failure ?? new Error(`the script failed its checks: ${versions[0].errors[0]}`);
  return { ...best, editError: failure?.message ?? null };
}

/**
 * Write a script, check its claims against the papers, and save both on the server, where /api/podcast-speech reads them.
 *
 * @returns {Promise<{ script: Object, savedAt: string, date: string, lengthNote: string|null,
 *   textModel: string, textUsage: Array<{tokensIn: number, tokensOut: number}>,
 *   check: {verdict: string, justification: string, flaggedClaims: Array}|null,
 *   editError: string|null, checkError: string|null }>}
 */
export async function prepareEpisode({
  episodeId,
  briefing,
  papers,
  length,
  profile,
  podcastNotes,
  model,
  speechModel,
  date,
  password,
  onStatus,
  signal,
}) {
  const provider = providerKeyForModel(model);
  const textUsage = []; // one entry per billed call, failed ones included
  const onUsage = (call) => textUsage.push(call);
  const ask = (step, input) =>
    retrying(
      () =>
        postToRoute(
          '/api/podcast-script',
          {
            step,
            ...input,
            briefing,
            papers,
            length,
            profile,
            podcastNotes,
            model,
            speechModel,
            date,
            password,
          },
          { onUsage, signal }
        ),
      provider,
      signal
    );
  const paperIds = papers.map((p) => p.arxivId);
  const { script, lengthNote, editError } = await writeScript(
    ask,
    (raw) => validateScript(raw, { paperIds, length }),
    onStatus,
    signal
  );

  throwIfAborted(signal);
  onStatus('Checking the script against the papers…');
  let checkError = null;
  const check = await callCheckBriefing({
    briefingObj: scriptAsBriefing(script),
    papers,
    provider,
    modelId: model,
    password,
    onUsage,
    signal,
    onFailure: (reason) => {
      checkError = reason;
    },
  });
  const prepared = {
    script,
    savedAt: new Date().toISOString(),
    date,
    lengthNote,
    textModel: model,
    textUsage,
    editError,
    check: check && {
      verdict: check.verdict,
      justification: check.justification,
      flaggedClaims: check.flaggedClaims ?? [],
    },
    checkError,
  };
  // The script is paid for and exists only here until it is saved.
  await retrying(
    () =>
      sendJson(
        episodeUrl(episodeId),
        { password, prepared },
        { method: 'PUT', provider: 'episodes', signal }
      ),
    'episodes',
    signal
  );
  return prepared;
}

// The claims check is non-fatal: if it fails twice, the reader decides about the
// script. `onFailure` gets a short reason. `papers` are the writer's own objects,
// so that the route compares the script with exactly what the writer saw
// (lib/synthesis/checkCorpus.js).
async function callCheckBriefing({
  briefingObj,
  papers,
  provider,
  modelId,
  password,
  onFailure,
  onUsage,
  signal,
}) {
  try {
    return await callWithRetries(
      () =>
        postToRoute(
          '/api/check-briefing',
          { briefing: briefingObj, papers, provider, model: modelId, password },
          { onUsage, signal }
        ),
      { provider: () => provider, maxRetries: 1, signal }
    );
  } catch (err) {
    if (isAbortError(err) || signal?.aborted) throw err;
    onFailure(err.status ? `HTTP ${err.status}: ${err.message}` : `network error: ${err.message}`);
    return null;
  }
}

/** Why a script waits for the reader before it is voiced, or null. */
export function heldReason({ check, checkError, editError, lengthNote }) {
  if (!check) return `The script could not be checked against the papers (${checkError}).`;
  if (check.verdict === 'YES') {
    return 'The check found claims in the script that the papers do not support.';
  }
  if (editError) {
    return `The script could not be edited (${editError}). This is the version before.`;
  }
  if (lengthNote) return `The script is not the length you chose: ${lengthNote}.`;
  return null;
}

/** Voice the saved script. Safe to call again after a failure. */
export async function voiceEpisode({
  episodeId,
  prepared,
  voices,
  speechModel,
  password,
  onStatus,
  signal,
}) {
  const { script, savedAt } = prepared;
  const chapterCount = script.chapters.length;
  for (let chapter = 0; chapter < chapterCount; chapter++) {
    onStatus(`Voicing chapter ${chapter + 1} of ${chapterCount}…`);
    const body = { episodeId, savedAt, chapter, voices, speechModel, password };
    const provider = SPEECH_MODELS[speechModel]?.provider;
    let reply;
    do {
      reply = await retrying(
        () => sendJson('/api/podcast-speech', body, { provider, signal }),
        provider,
        signal
      );
    } while (reply.more);
  }
}

async function getEpisode(id, password, query = '') {
  const response = await fetch(`${episodeUrl(id)}${query}`, {
    headers: { 'x-aparture-password': encodePasswordHeader(password) },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

/** @returns {Promise<{ episode: Object|null, held: Object|null }>} */
export const loadEpisode = async (id, password) => (await getEpisode(id, password)).json();

export const loadEpisodeAudio = async (id, password) =>
  (await getEpisode(id, password, '?audio=1')).blob();
