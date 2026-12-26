// Resolve an API key for a Phase 1/1.5 API route.
// Accepts either a client-supplied key (BYOK path) or a password that is
// validated against ACCESS_PASSWORD and swapped for the server-side env-var
// key for the requested provider.
//
// Returns { apiKey } on success, or { error, status } on auth failure.

import { checkAccessPassword } from '../auth/checkAccessPassword.js';
import { PROVIDERS } from './providers.js';

export function resolveApiKey({ clientApiKey, password, provider }) {
  if (clientApiKey) {
    return { apiKey: clientApiKey };
  }
  if (!password) {
    return { apiKey: null };
  }
  if (!checkAccessPassword(password)) {
    return { error: 'invalid password', status: 401 };
  }
  const envKey = PROVIDERS[provider]?.apiKeyEnv;
  const apiKey = envKey ? process.env[envKey] : null;
  return { apiKey: apiKey ?? null };
}
