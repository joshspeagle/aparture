import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  LLMRateLimitBarrier,
  getLLMBarrier,
  LLM_MAX_RETRY_AFTER_MS,
} from '../../../lib/analyzer/rateLimit.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('LLMRateLimitBarrier', () => {
  it('acquire() returns immediately when not rate-limited', async () => {
    const b = new LLMRateLimitBarrier();
    const before = Date.now();
    await b.acquire();
    expect(Date.now() - before).toBeLessThan(50);
  });

  it('acquire() waits at least retryAfterMs after rateLimited()', async () => {
    vi.useFakeTimers();
    const b = new LLMRateLimitBarrier();
    b.rateLimited({ retryAfterMs: 5000 });
    let resolved = false;
    const p = b.acquire().then(() => {
      resolved = true;
    });
    await vi.advanceTimersByTimeAsync(4500);
    expect(resolved).toBe(false);
    await vi.advanceTimersByTimeAsync(600);
    await p;
    expect(resolved).toBe(true);
  });

  it('caps retry-after at LLM_MAX_RETRY_AFTER_MS', async () => {
    vi.useFakeTimers();
    const b = new LLMRateLimitBarrier();
    b.rateLimited({ retryAfterMs: 600000 }); // 10 minutes
    let resolved = false;
    const p = b.acquire().then(() => {
      resolved = true;
    });
    await vi.advanceTimersByTimeAsync(LLM_MAX_RETRY_AFTER_MS + 100);
    await p;
    expect(resolved).toBe(true);
  });

  it('multiple rateLimited() calls take the longest pause (not additive)', async () => {
    vi.useFakeTimers();
    const b = new LLMRateLimitBarrier();
    b.rateLimited({ retryAfterMs: 2000 });
    b.rateLimited({ retryAfterMs: 5000 });
    b.rateLimited({ retryAfterMs: 1000 }); // shorter, ignored
    let resolved = false;
    const p = b.acquire().then(() => {
      resolved = true;
    });
    await vi.advanceTimersByTimeAsync(4900);
    expect(resolved).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await p;
    expect(resolved).toBe(true);
  });

  it('honors a rateLimited() extension that fires mid-sleep (re-reads pausedUntil)', async () => {
    vi.useFakeTimers();
    const b = new LLMRateLimitBarrier();
    b.rateLimited({ retryAfterMs: 3000 });
    let resolved = false;
    const p = b.acquire().then(() => {
      resolved = true;
    });

    // Partway through the original 3s window, another worker hits a 429 and
    // extends the pause to 5s-from-now. The in-flight acquire() must NOT wake
    // at the original 3s mark — it should re-read pausedUntil and keep waiting.
    await vi.advanceTimersByTimeAsync(2000);
    b.rateLimited({ retryAfterMs: 5000 }); // extend: now ~5s from this instant

    // Advance past the ORIGINAL window (total 3.1s elapsed). Still paused.
    await vi.advanceTimersByTimeAsync(1100);
    expect(resolved).toBe(false);

    // Advance to clear the EXTENDED window (5s after the 2s mark = 7s total).
    await vi.advanceTimersByTimeAsync(4000);
    await p;
    expect(resolved).toBe(true);
  });

  it('acquire(abortSignal) breaks a long pause early when aborted', async () => {
    vi.useFakeTimers();
    const b = new LLMRateLimitBarrier();
    b.rateLimited({ retryAfterMs: 60000 });
    const controller = new AbortController();
    let resolved = false;
    const p = b.acquire(controller.signal).then(() => {
      resolved = true;
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(resolved).toBe(false);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    await p;
    expect(resolved).toBe(true);
  });

  it('acquire() waits without a signal', async () => {
    vi.useFakeTimers();
    const b = new LLMRateLimitBarrier();
    b.rateLimited({ retryAfterMs: 2000 });
    let resolved = false;
    const p = b.acquire().then(() => {
      resolved = true;
    });
    await vi.advanceTimersByTimeAsync(1900);
    expect(resolved).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await p;
    expect(resolved).toBe(true);
  });

  it('handles null/undefined retryAfterMs gracefully', () => {
    const b = new LLMRateLimitBarrier();
    expect(() => b.rateLimited({ retryAfterMs: null })).not.toThrow();
    expect(() => b.rateLimited({ retryAfterMs: undefined })).not.toThrow();
    expect(b.pausedUntil).toBeLessThanOrEqual(Date.now());
  });
});

describe('getLLMBarrier', () => {
  it('returns the same barrier instance for the same provider', () => {
    const a1 = getLLMBarrier('google');
    const a2 = getLLMBarrier('google');
    expect(a1).toBe(a2);
  });

  it('is case-insensitive on provider key', () => {
    const a = getLLMBarrier('Anthropic');
    const b = getLLMBarrier('anthropic');
    expect(a).toBe(b);
  });

  it('returns separate barriers per provider', () => {
    const g = getLLMBarrier('google');
    const a = getLLMBarrier('anthropic');
    const o = getLLMBarrier('openai');
    expect(g).not.toBe(a);
    expect(a).not.toBe(o);
  });
});
