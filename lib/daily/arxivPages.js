// Requests to arxiv.org itself, for the text and the figures of papers. Its
// robots.txt asks for 15 seconds between them.

import { arxivHeaders } from '../arxiv/headers.js';
import { abortableDelay, throwIfAborted } from '../abort.js';
import { arxivPageSpacingMs } from '../arxiv/spacing.js';
import { parseRetryAfterHeader } from '../llm/retryAfter.js';

const TIMEOUT_MS = 90_000;
const RETRIES = 3;
const MAX_PAUSE_MS = 120_000;
const PASSING = new Set([429, 500, 502, 503, 504]);

/**
 * @param {Object} [options]
 * @param {() => number} [options.spacing]  milliseconds between two requests
 * @param {AbortSignal} [options.signal]
 * @param {(line: string) => void} [options.log]
 * @returns {(address: string) => Promise<Buffer | null>}  gets an address below
 *   https://arxiv.org/, and null when arXiv has nothing there
 */
export function openArxivPages({ spacing = arxivPageSpacingMs, signal, log = () => {} } = {}) {
  let last = null;

  async function attempt(url) {
    if (last !== null) await abortableDelay(last + spacing() - Date.now(), signal);
    try {
      const response = await fetch(url, {
        headers: arxivHeaders(),
        signal: AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), ...(signal ? [signal] : [])]),
      });
      if (response.ok) return { body: Buffer.from(await response.arrayBuffer()) };
      if (response.status === 404) return { body: null };
      return {
        problem: `arXiv answered ${response.status}`,
        isPassing: PASSING.has(response.status),
        pause: parseRetryAfterHeader(response.headers.get('retry-after')),
      };
    } catch (error) {
      throwIfAborted(signal);
      return { problem: `the connection failed (${error.message})`, isPassing: true };
    } finally {
      last = Date.now();
    }
  }

  return async (address) => {
    const url = new URL(address, 'https://arxiv.org/').href;
    for (let retry = 0; ; retry++) {
      const { body, problem, isPassing, pause } = await attempt(url);
      if (!problem) return body;
      const wait = pause ?? 10_000 * 3 ** retry;
      if (!isPassing || retry === RETRIES || wait > MAX_PAUSE_MS) {
        throw new Error(`${url}: ${problem}`);
      }
      log(`${url}: ${problem}. Trying again in ${Math.round(wait / 1000)} s.`);
      await abortableDelay(wait, signal);
    }
  };
}
