// Access tokens for the Gemini Notebook API, from the sign-in that Google's
// own `gcloud` tool keeps on this computer (Application Default Credentials).
// Aparture never sees a Google password and stores no Google token of its own.
// Server-only.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const NOTEBOOK_SCOPE = 'https://www.googleapis.com/auth/notebook';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

const SIGN_IN_COMMAND =
  'gcloud auth application-default login --scopes=https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/notebook';

/** A missing or unusable Google setup, with a message that says what to do. */
export class NotebookSetupError extends Error {
  constructor(message) {
    super(message);
    this.name = 'NotebookSetupError';
  }
}

export function credentialsPath(env = process.env, platform = process.platform) {
  if (env.GOOGLE_APPLICATION_CREDENTIALS) return env.GOOGLE_APPLICATION_CREDENTIALS;
  const dir =
    env.CLOUDSDK_CONFIG ||
    (platform === 'win32'
      ? path.join(env.APPDATA ?? '', 'gcloud')
      : path.join(os.homedir(), '.config', 'gcloud'));
  return path.join(dir, 'application_default_credentials.json');
}

const TOKEN_TIMEOUT_MS = 30_000;

/** @returns {Promise<{ accessToken: string, projectId: string }>} */
export async function getNotebookCredentials({ signal } = {}) {
  let saved;
  try {
    saved = JSON.parse(await fs.readFile(credentialsPath(), 'utf8'));
  } catch (err) {
    // A parse error can quote the file, so its message is never passed on.
    const problem =
      err.code === 'ENOENT'
        ? 'Aparture found no Google sign-in on this computer.'
        : 'Aparture could not read the Google sign-in saved on this computer.';
    throw new NotebookSetupError(`${problem} Run: ${SIGN_IN_COMMAND}`);
  }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    throw new NotebookSetupError(
      `The saved Google sign-in is not a JSON object. Unset GOOGLE_APPLICATION_CREDENTIALS if it is set, then run: ${SIGN_IN_COMMAND}`
    );
  }
  if (saved.type !== 'authorized_user') {
    throw new NotebookSetupError(
      `Gemini Notebook needs a personal Google account, and the saved Google credentials are of type "${saved.type}". Unset GOOGLE_APPLICATION_CREDENTIALS if it is set, then run: ${SIGN_IN_COMMAND}`
    );
  }
  const projectId = process.env.GOOGLE_CLOUD_PROJECT || saved.quota_project_id;
  if (!projectId) {
    throw new NotebookSetupError(
      'No Google Cloud project is set. Run: gcloud auth application-default set-quota-project YOUR_PROJECT_ID'
    );
  }
  if (!saved.client_id || !saved.client_secret || !saved.refresh_token) {
    throw new NotebookSetupError(
      `The saved Google sign-in is missing required fields. Run: ${SIGN_IN_COMMAND}`
    );
  }

  const timeout = AbortSignal.timeout(TOKEN_TIMEOUT_MS);
  const fetchSignal = signal ? AbortSignal.any([timeout, signal]) : timeout;
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: saved.client_id,
      client_secret: saved.client_secret,
      refresh_token: saved.refresh_token,
      grant_type: 'refresh_token',
    }),
    signal: fetchSignal,
  });
  const token = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (token.error === 'invalid_grant') {
      throw new NotebookSetupError(`Your Google sign-in has expired. Run: ${SIGN_IN_COMMAND}`);
    }
    throw new Error(`Google sign-in failed (${response.status}): ${token.error ?? 'no details'}`);
  }
  if (!(token.scope ?? '').split(' ').includes(NOTEBOOK_SCOPE)) {
    throw new NotebookSetupError(
      `Your Google sign-in does not cover Gemini Notebook. Run: ${SIGN_IN_COMMAND}`
    );
  }
  return { accessToken: token.access_token, projectId };
}
