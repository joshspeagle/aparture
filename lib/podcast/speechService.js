// Which service voices an episode: Google, ElevenLabs, or one that the user runs
// or rents and that takes OpenAI's speech requests, like Kokoro on their own
// computer. Server-only.

import { resolveRouteAuth } from '../llm/resolveRouteAuth.js';
import { OWN_SERVICE_ID, SPEECH_MODELS } from '../../utils/speechModels.js';

const refused = (error) => ({ ok: false, status: 400, error });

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
    return refused(`unknown speech model: ${speechModel}`);
  }
  const { provider, envVoices } = SPEECH_MODELS[speechModel];
  const resolved =
    speechModel === OWN_SERVICE_ID ? ownService() : resolveRouteAuth({ password, provider });
  if (!resolved.ok) return resolved;
  // Saved audio is found by what is in `service`, so nothing else goes in.
  const { apiKey, model = speechModel, baseUrl } = resolved;
  const service = { provider, model, apiKey, ...(baseUrl && { baseUrl }) };
  if (!envVoices) return { ok: true, service };

  // "one, two" names host A's voice and host B's. One name serves both.
  const [setting, fallback] = envVoices;
  const [A, B = A] = (process.env[setting] || fallback).split(',').map((name) => name.trim());
  if (!A || !B) return refused(`${setting} must name two voices, separated by a comma`);
  return { ok: true, service, voices: { A, B } };
}

// The address comes from the server's settings alone, so no request can point
// the server, or the key, somewhere else.
function ownService() {
  const {
    APARTURE_SPEECH_URL: baseUrl,
    APARTURE_SPEECH_KEY: apiKey,
    APARTURE_SPEECH_MODEL: model,
  } = process.env;
  if (!baseUrl) {
    return refused(
      'no speech service: set APARTURE_SPEECH_URL in .env.local and restart the server'
    );
  }
  const url = URL.canParse(baseUrl) ? new URL(baseUrl) : null;
  if (!/^https?:$/.test(url?.protocol) || url.username || url.password || url.search || url.hash) {
    return refused(
      'APARTURE_SPEECH_URL must look like http://localhost:8880/v1, with any key in APARTURE_SPEECH_KEY'
    );
  }
  return {
    ok: true,
    baseUrl: (url.origin + url.pathname).replace(/\/+$/, ''),
    apiKey,
    model: model || 'kokoro',
  };
}
