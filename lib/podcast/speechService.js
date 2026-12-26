// Which service voices an episode: Google, or one that the user runs or rents
// and that takes OpenAI's speech requests, like Kokoro on their own computer.
// Server-only.

import { resolveRouteAuth } from '../llm/resolveRouteAuth.js';
import { OWN_SERVICE_ID, SPEECH_MODELS } from '../../utils/speechModels.js';

// Kokoro's names, so that a local Kokoro server needs only its address.
const DEFAULT_MODEL = 'kokoro';
const DEFAULT_VOICES = 'af_heart,am_michael';

/**
 * @param {string} speechModel an id from SPEECH_MODELS
 * @param {string} password checked by the route already
 * @returns {{ ok: true, service: Object, voices?: {A: string, B: string} }
 *   | { ok: false, status: number, error: string }}
 *   `service` is what callModel needs besides the speech. `voices` is there
 *   when .env.local names them.
 */
export function resolveSpeechService(speechModel, password) {
  if (!Object.hasOwn(SPEECH_MODELS, String(speechModel))) {
    return { ok: false, status: 400, error: `unknown speech model: ${speechModel}` };
  }
  if (speechModel !== OWN_SERVICE_ID) {
    const auth = resolveRouteAuth({ password, provider: 'google' });
    if (!auth.ok) return auth;
    return { ok: true, service: { provider: 'google', model: speechModel, apiKey: auth.apiKey } };
  }

  // The address comes from the server's settings alone, so no request can
  // point the server, or the key, somewhere else.
  const {
    APARTURE_SPEECH_URL: baseUrl,
    APARTURE_SPEECH_KEY: apiKey,
    APARTURE_SPEECH_MODEL: model,
    APARTURE_SPEECH_VOICES: names,
  } = process.env;
  if (!baseUrl) {
    const error = 'no speech service: set APARTURE_SPEECH_URL in .env.local and restart the server';
    return { ok: false, status: 400, error };
  }
  const url = URL.canParse(baseUrl) ? new URL(baseUrl) : null;
  if (!/^https?:$/.test(url?.protocol) || url.username || url.password || url.search || url.hash) {
    const error =
      'APARTURE_SPEECH_URL must look like http://localhost:8880/v1, with any key in APARTURE_SPEECH_KEY';
    return { ok: false, status: 400, error };
  }
  const [A, B = A] = (names || DEFAULT_VOICES)
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  return {
    ok: true,
    service: {
      provider: OWN_SERVICE_ID,
      baseUrl: (url.origin + url.pathname).replace(/\/+$/, ''),
      apiKey,
      model: model || DEFAULT_MODEL,
    },
    voices: { A, B },
  };
}
