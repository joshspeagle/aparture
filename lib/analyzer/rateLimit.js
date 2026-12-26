// The retry policy and the worker pool for calls to a model.

import { abortError, abortableDelay, isAbortError, throwIfAborted } from '../abort.js';
import { RateLimitError, isNonRetryableError } from './RateLimitError.js';

export const LLM_MAX_RETRY_AFTER_MS = 60000;

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Abort-aware sleep: resolves early (without throwing) when the signal fires.
// Falls back to a plain sleep for duck-typed `{aborted}` test stand-ins that
// lack addEventListener — callers re-check `signal.aborted` in their loop.
function sleepUnlessAborted(ms, signal) {
  if (!signal || typeof signal.addEventListener !== 'function') return sleep(ms);
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Per-provider barrier for rate limits. When one of several concurrent workers
 * gets a 429, the others that retry wait too: Gemini's limit counts for the
 * project, so they are about to trip it as well. acquire() returns at once when
 * the provider is not rate-limited.
 */
export class LLMRateLimitBarrier {
  constructor() {
    this.pausedUntil = 0;
  }

  async acquire(abortSignal = null) {
    // Loop, re-reading pausedUntil each iteration: another worker may call
    // rateLimited() mid-sleep and extend the window. A single snapshotted
    // sleep would wake too early and hammer the still-rate-limited provider.
    // Optional abortSignal breaks the wait early (pauses run up to 60 s);
    // callers are expected to re-check the signal after acquire resolves.
    while (true) {
      if (abortSignal?.aborted) return;
      const waitMs = this.pausedUntil - Date.now();
      if (waitMs <= 0) break;
      await sleepUnlessAborted(waitMs, abortSignal);
    }
  }

  rateLimited({ retryAfterMs }) {
    const capped = Math.min(Math.max(0, retryAfterMs ?? 0), LLM_MAX_RETRY_AFTER_MS);
    const target = Date.now() + capped;
    if (target > this.pausedUntil) this.pausedUntil = target;
  }
}

// Every call to a provider shares its barrier.
const _llmBarriers = new Map();
export function getLLMBarrier(provider) {
  const key = (provider ?? 'unknown').toLowerCase();
  let barrier = _llmBarriers.get(key);
  if (!barrier) {
    barrier = new LLMRateLimitBarrier();
    _llmBarriers.set(key, barrier);
  }
  return barrier;
}

const FIRST_RATE_LIMIT_PAUSE_MS = 5000;
const FIRST_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30000;

const doubling = (firstMs, attempt) => Math.min(MAX_BACKOFF_MS, firstMs * 2 ** attempt);

/**
 * The retry policy for every model call.
 *
 *   - An error marked `retryable: false` is thrown at once: a refusal, a bad
 *     key, an exhausted quota, a reply the route has already tried to correct.
 *   - A reply that was billed but cannot be used is asked for once more.
 *   - Rate limits and passing failures get up to `maxRetries` more attempts. A
 *     rate limit pauses the provider for 5 s and then twice as long each time,
 *     or for its Retry-After when that is longer. Providers can send "0s" while
 *     the limit still holds. Other failures back off from 1 s the same way.
 *   - Every retry first waits out the provider's shared pause, which another
 *     worker may have set in the meantime.
 *
 * @param {() => Promise<T>} call
 * @param {Object} options
 * @param {() => string} options.provider  the provider the next attempt will use
 * @param {number} [options.maxRetries]
 * @param {AbortSignal} [options.signal]
 * @param {(error: Error, retry: number) => void} [options.onRetry]
 * @returns {Promise<T>}
 * @template T
 */
export async function callWithRetries(
  call,
  { provider, maxRetries = 4, signal, onRetry = () => {} }
) {
  let unusableReplies = 0;
  for (let attempt = 0; ; attempt++) {
    try {
      throwIfAborted(signal);
      const result = await call();
      throwIfAborted(signal);
      return result;
    } catch (error) {
      // fetch() rejects an aborted request with a DOMException('AbortError'),
      // not with abortError(): normalize both, so that a
      // stopped run spends no retry and no status line.
      if (isAbortError(error) || signal?.aborted) throw abortError();
      if (isNonRetryableError(error)) throw error;
      if (error.code === 'UNUSABLE_REPLY' && ++unusableReplies > 1) throw error;

      const rateLimited = error instanceof RateLimitError;
      if (rateLimited) {
        getLLMBarrier(error.provider).rateLimited({
          retryAfterMs: Math.max(
            error.retryAfterMs ?? 0,
            doubling(FIRST_RATE_LIMIT_PAUSE_MS, attempt)
          ),
        });
      }
      if (attempt >= maxRetries) throw error;
      onRetry(error, attempt + 1);
      if (!rateLimited) {
        const jitter = 0.8 + 0.4 * Math.random();
        await abortableDelay(doubling(FIRST_BACKOFF_MS, attempt) * jitter, signal);
      }
      await getLLMBarrier(provider()).acquire(signal);
    }
  }
}

/**
 * Runs independent tasks, `concurrency` at a time and in input order. An error
 * that is an abort or has `fatal: true` stops the pool: no further task starts,
 * and run() rejects with the first such error once the tasks in flight have
 * ended. Any other error is logged, so each task has to handle its own.
 */
export class AnalysisWorkerPool {
  /** @param {{concurrency: number}} options */
  constructor({ concurrency }) {
    this.concurrency = concurrency;
  }

  async run(tasks, workerFn) {
    let next = 0;
    let halting = null;
    const work = async () => {
      while (!halting && next < tasks.length) {
        const task = tasks[next++];
        try {
          await workerFn(task);
        } catch (err) {
          if (isAbortError(err) || err?.fatal === true) halting ??= err;
          else console.warn('AnalysisWorkerPool: task threw', err);
        }
      }
    };
    await Promise.all(Array.from({ length: this.concurrency }, work));
    if (halting) throw halting;
  }
}
