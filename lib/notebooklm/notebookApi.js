// Client for Google's Gemini Notebook API (Public Preview since November
// 2026): create a notebook and add text sources. The API can't yet start or
// return an Audio Overview, so the reader does that step in the notebook.
// Server-only. Docs: https://developers.google.com/notebook/docs

import { abortableDelay, isAbortError, untilAborted } from '../abort.js';
import { parseRetryAfterHeader, parseGoogleRetryDelay } from '../llm/retryAfter.js';
import { NotebookSetupError } from './googleCredentials.js';

const BASE_URL = 'https://notebook.googleapis.com/v1';

const MAX_ATTEMPTS = 4;
const MAX_WAIT_MS = 65_000;
// Google suggests polling from 2 s up to 10 s apart. Reading the sources goes on
// in the notebook either way, so the wait is only long enough to catch a file
// that is refused straight away.
const POLL = { firstMs: 2_000, maxMs: 10_000, totalMs: 30_000 };

// What the reader can fix, for the refusals Google documents.
function setupProblem(status, text, projectId) {
  if (text.includes('WORKSPACE_ACCOUNT_NOT_SUPPORTED')) {
    return 'Gemini Notebook’s API accepts personal Google accounts only, for now. Sign in with one and try again.';
  }
  if (status === 404 && text.includes('Account not found')) {
    return 'This Google account has never opened Gemini Notebook. Open it once at notebook.google.com, then try again.';
  }
  if (status === 403 && /SERVICE_DISABLED|has not been used in project/.test(text)) {
    return `The Gemini Notebook API is off in your Google Cloud project. Run: gcloud services enable notebook.googleapis.com --project=${projectId}. It can take a few minutes to work.`;
  }
  return null;
}

const REQUEST_TIMEOUT_MS = 30_000;

export function createNotebookClient({ accessToken, projectId, sleep = null, signal }) {
  const pause = (ms) => (sleep ? untilAborted(sleep(ms), signal) : abortableDelay(ms, signal));

  async function call(method, resource, body) {
    for (let attempt = 1; ; attempt++) {
      signal?.throwIfAborted();
      const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      const fetchSignal = signal ? AbortSignal.any([timeout, signal]) : timeout;
      const response = await fetch(`${BASE_URL}/${resource}`, {
        method,
        headers: {
          authorization: `Bearer ${accessToken}`,
          'x-goog-user-project': projectId,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: fetchSignal,
      });
      if (response.ok) return response.json();
      const text = await response.text();
      const wait =
        parseRetryAfterHeader(response.headers.get('retry-after')) ??
        parseGoogleRetryDelay(text) ??
        10_000 * attempt;
      // Only a rate limit is retried: a create that failed any other way may
      // still have gone through, and the API can't delete a duplicate.
      if (response.status === 429 && attempt < MAX_ATTEMPTS && wait <= MAX_WAIT_MS) {
        await pause(wait);
        continue;
      }
      const problem = setupProblem(response.status, text, projectId);
      if (problem) throw new NotebookSetupError(problem);
      let message = text;
      try {
        message = JSON.parse(text).error?.message ?? text;
      } catch {
        // Not JSON; use the text as it came.
      }
      throw new Error(`Gemini Notebook answered ${response.status}: ${message.slice(0, 300)}`);
    }
  }

  const createNotebook = (title) => call('POST', 'notebooks', { display_name: title });

  const addMarkdown = (notebookName, title, content) =>
    call('POST', `${notebookName}/sources`, {
      display_name: title,
      mime_type: 'text/markdown',
      text_content: { content },
    });

  /**
   * Poll until every source is ACTIVE or FAILED, or the time runs out. One
   * list request covers them all: Google allows 60 reads a minute.
   */
  async function waitForSources(notebookName, sources) {
    let delay = POLL.firstMs;
    let waited = 0;
    let current = sources;
    const pending = (s) => s.state !== 'ACTIVE' && s.state !== 'FAILED';
    while (current.some(pending) && waited < POLL.totalMs) {
      await pause(delay);
      waited += delay;
      delay = Math.min(delay * 1.5, POLL.maxMs);
      const { sources: listed = [] } = await call('GET', `${notebookName}/sources?pageSize=100`);
      const byName = new Map(listed.filter((s) => s?.name).map((s) => [s.name, s]));
      current = current.map((s) => (s?.name ? (byName.get(s.name) ?? s) : s));
    }
    return current;
  }

  return { createNotebook, addMarkdown, waitForSources, signal };
}

/**
 * Create a notebook and add each file to it as a Markdown source.
 *
 * A source that can't be added is reported and the rest still go in, because
 * a half-filled notebook can't be deleted through the API and is easy to
 * finish by hand.
 *
 * @param {Object} client from createNotebookClient
 * @param {{ title: string, files: Object<string, string> }} input
 * @returns {Promise<Array<{ file: string, state: string, error: string|null }>>}
 */
export async function fillNotebook(client, { title, files }) {
  const { name } = await client.createNotebook(title);
  let sources = [];
  for (const [file, content] of Object.entries(files)) {
    try {
      sources.push(await client.addMarkdown(name, file, content));
    } catch (err) {
      if (client.signal?.aborted || isAbortError(err)) throw err;
      sources.push({ state: 'FAILED', error: { message: err.message } });
    }
  }
  try {
    sources = await client.waitForSources(name, sources);
  } catch (err) {
    if (client.signal?.aborted || isAbortError(err)) throw err;
    // The files are in; only their progress is unknown.
    console.warn('[notebook] could not read source status:', err.message);
  }
  return Object.keys(files).map((file, i) => ({
    file,
    state: sources[i].state,
    error: sources[i].error?.message ?? null,
  }));
}
