// The retry policy and the worker pool of lib/analyzer/rateLimit.js. The barrier
// behind the retries has its own file, llmBarrier.test.js.

import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest';
import { ContentRefusalError } from '../../../lib/analyzer/ContentRefusalError.js';
import { NonRetryableRouteError, RateLimitError } from '../../../lib/analyzer/RateLimitError.js';
import { AnalysisWorkerPool, callWithRetries, sleep } from '../../../lib/analyzer/rateLimit.js';

describe('sleep', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves after the specified ms', async () => {
    const p = sleep(100);
    let resolved = false;
    p.then(() => {
      resolved = true;
    });
    await vi.advanceTimersByTimeAsync(50);
    expect(resolved).toBe(false);
    await vi.advanceTimersByTimeAsync(60);
    expect(resolved).toBe(true);
  });
});

describe('callWithRetries', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // No jitter.
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // Fails with each of the errors in turn, and then answers. Records when it was called.
  function flaky(...errors) {
    const startedAt = Date.now();
    const seconds = [];
    const call = async () => {
      seconds.push((Date.now() - startedAt) / 1000);
      if (errors.length > 0) throw errors.shift();
      return 'reply';
    };
    return { call, seconds };
  }
  // Each test has a provider of its own, because the pauses are kept per provider.
  const limited = (provider, status = 429, retryAfterMs = 0) =>
    new RateLimitError({ provider, status, retryAfterMs });
  const settle = async (promise) => {
    const result = promise.then(
      (value) => ({ value }),
      (error) => ({ error })
    );
    await vi.runAllTimersAsync();
    return result;
  };

  it('backs off from one second after failures that can pass', async () => {
    const { call, seconds } = flaky(new Error('a'), new Error('b'), new Error('c'));
    const onRetry = vi.fn();
    const { value } = await settle(callWithRetries(call, { provider: () => 'passing', onRetry }));
    expect(value).toBe('reply');
    expect(seconds).toEqual([0, 1, 3, 7]);
    expect(onRetry.mock.calls.map(([error, retry]) => [error.message, retry])).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 3],
    ]);
  });

  it('gives up after maxRetries with the last error', async () => {
    const { call, seconds } = flaky(new Error('a'), new Error('b'), new Error('c'));
    const { error } = await settle(
      callWithRetries(call, { provider: () => 'outage', maxRetries: 1 })
    );
    expect(error.message).toBe('b');
    expect(seconds).toHaveLength(2);
  });

  it.each([
    ['a refused key', new NonRetryableRouteError({ provider: 'x', status: 401 })],
    ['a safety refusal', new ContentRefusalError({ provider: 'x', message: 'declined' })],
  ])('makes one call for %s', async (_, failure) => {
    const { call, seconds } = flaky(failure);
    expect((await settle(callWithRetries(call, { provider: () => 'x' }))).error).toBe(failure);
    expect(seconds).toEqual([0]);
  });

  it('asks once more for a reply that cannot be used', async () => {
    const unusable = () => Object.assign(new Error('not JSON'), { code: 'UNUSABLE_REPLY' });
    const once = flaky(unusable());
    const twice = flaky(unusable(), unusable());
    const run = ({ call }) => settle(callWithRetries(call, { provider: () => 'unusable' }));
    expect((await run(once)).value).toBe('reply');
    expect((await run(twice)).error.message).toBe('not JSON');
    expect(twice.seconds).toHaveLength(2);
  });

  // Providers can send "0s" while the limit still holds.
  it.each([429, 503, 529])(
    'waits 5 s after a %i, and then twice as long each time',
    async (status) => {
      const provider = `limit-${status}`;
      const errors = [1, 2, 3].map(() => limited(provider, status));
      const { call, seconds } = flaky(...errors);
      await settle(callWithRetries(call, { provider: () => provider }));
      expect(seconds).toEqual([0, 5, 15, 35]);
    }
  );

  it('waits as long as a longer Retry-After says', async () => {
    const { call, seconds } = flaky(limited('patient', 429, 20_000));
    await settle(callWithRetries(call, { provider: () => 'patient' }));
    expect(seconds).toEqual([0, 20]);
  });

  it("holds another call's retry until the provider's pause is over", async () => {
    const first = flaky(limited('shared', 429, 20_000));
    const second = flaky(new Error('passing'));
    const options = { provider: () => 'shared' };
    await settle(
      Promise.all([callWithRetries(first.call, options), callWithRetries(second.call, options)])
    );
    expect(second.seconds).toEqual([0, 20]);
  });

  it('ends at once when the signal fires, without another call', async () => {
    const controller = new AbortController();
    const { call, seconds } = flaky(limited('stopped', 429, 60_000));
    const onRetry = vi.fn();
    const running = settle(
      callWithRetries(call, { provider: () => 'stopped', signal: controller.signal, onRetry })
    );
    controller.abort();
    expect((await running).error.message).toBe('Operation aborted');
    expect(seconds).toHaveLength(1);
  });

  it("turns fetch's AbortError into the app's own", async () => {
    const { call, seconds } = flaky(new DOMException('gone', 'AbortError'));
    const { error } = await settle(callWithRetries(call, { provider: () => 'fetch' }));
    expect(error.message).toBe('Operation aborted');
    expect(seconds).toHaveLength(1);
  });
});

describe('AnalysisWorkerPool', () => {
  it('empty tasks returns immediately', async () => {
    const pool = new AnalysisWorkerPool({ concurrency: 3 });
    const workerFn = vi.fn();
    await pool.run([], workerFn);
    expect(workerFn).not.toHaveBeenCalled();
  });

  it('dispatches every task exactly once', async () => {
    const pool = new AnalysisWorkerPool({ concurrency: 3 });
    const tasks = [10, 20, 30, 40, 50];
    const seen = [];
    await pool.run(tasks, async (task) => {
      seen.push(task);
    });
    expect(seen.sort((a, b) => a - b)).toEqual([10, 20, 30, 40, 50]);
  });

  it('never exceeds concurrency', async () => {
    const pool = new AnalysisWorkerPool({ concurrency: 3 });
    let inFlight = 0;
    let maxInFlight = 0;
    const tasks = Array.from({ length: 10 }, (_, i) => i);
    await pool.run(tasks, async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 10));
      inFlight--;
    });
    expect(maxInFlight).toBe(3);
  });

  it('task exceptions are caught and do not halt the pool', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => vi.restoreAllMocks());
    const pool = new AnalysisWorkerPool({ concurrency: 2 });
    const tasks = [1, 2, 3, 4];
    const completed = [];
    await pool.run(tasks, async (task) => {
      if (task === 2) throw new Error('boom');
      completed.push(task);
    });
    expect(completed.sort()).toEqual([1, 3, 4]);
  });

  it('a fatal task error halts the pool and run() rejects with it', async () => {
    const pool = new AnalysisWorkerPool({ concurrency: 1 });
    const started = [];
    const fatal = Object.assign(new Error('halt the run'), { fatal: true });
    await expect(
      pool.run([1, 2, 3, 4], async (task) => {
        started.push(task);
        if (task === 2) throw fatal;
      })
    ).rejects.toBe(fatal);
    // No task was dispatched after the fatal one.
    expect(started).toEqual([1, 2]);
  });

  it('a fatal error lets in-flight siblings finish, then rejects with the first fatal', async () => {
    const pool = new AnalysisWorkerPool({ concurrency: 3 });
    const finished = [];
    const first = Object.assign(new Error('first'), { fatal: true });
    const second = Object.assign(new Error('second'), { fatal: true });
    await expect(
      pool.run([1, 2, 3, 4, 5, 6], async (task) => {
        if (task === 1) throw first;
        await new Promise((r) => setTimeout(r, 10));
        if (task === 2) throw second;
        finished.push(task);
      })
    ).rejects.toBe(first);
    // Tasks 2 and 3 were already in flight; nothing past them was claimed.
    expect(finished).toEqual([3]);
  });

  it('an abort error thrown by a task halts the pool and rejects run()', async () => {
    const pool = new AnalysisWorkerPool({ concurrency: 1 });
    const started = [];
    await expect(
      pool.run([1, 2, 3], async (task) => {
        started.push(task);
        if (task === 1) throw new Error('Operation aborted');
      })
    ).rejects.toThrow('Operation aborted');
    expect(started).toEqual([1]);
  });
});
