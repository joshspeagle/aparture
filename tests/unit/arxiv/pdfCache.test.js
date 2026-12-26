import { describe, it, expect, vi, onTestFinished } from 'vitest';
import { createPdfCache } from '../../../lib/arxiv/pdfCache.js';

const pdf = (bytes) => vi.fn(async () => Buffer.alloc(bytes));

describe('createPdfCache', () => {
  it('drops the least recently used PDFs above the byte limit', async () => {
    const load = createPdfCache({ maxBytes: 100 });
    await load('a', pdf(40));
    await load('b', pdf(40));
    await load('a', pdf(40));
    await load('c', pdf(40));

    const [a, b] = [pdf(40), pdf(40)];
    await load('a', a);
    await load('b', b);
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('forgets a PDF after its time is up', async () => {
    vi.useFakeTimers();
    onTestFinished(() => vi.useRealTimers());
    const load = createPdfCache({ ttlMs: 1000 });
    const download = pdf(1);
    await load('a', download);
    vi.advanceTimersByTime(1000);
    await load('a', download);
    expect(download).toHaveBeenCalledTimes(2);
  });

  it('shares a download in progress, and does not keep a failure', async () => {
    const load = createPdfCache();
    const failing = vi.fn(async () => {
      throw new Error('HTTP 503');
    });
    const both = await Promise.allSettled([load('a', failing), load('a', failing)]);
    expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(failing).toHaveBeenCalledTimes(1);

    const download = pdf(1);
    await load('a', download);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('a request does not join a download that nobody wanted and that is still closing', async () => {
    const load = createPdfCache();
    const stop = new AbortController();
    let closed;
    const closing = load(
      'a',
      async (assertWanted) => {
        try {
          stop.abort();
          await null;
          assertWanted();
        } finally {
          await new Promise((resolve) => (closed = resolve));
        }
      },
      stop.signal
    ).catch((err) => err.name);
    await vi.waitFor(() => expect(closed).toBeDefined());

    const download = pdf(1);
    expect(await load('a', download, new AbortController().signal)).toHaveLength(1);
    closed();
    expect(await closing).toBe('AbortError');
    // The failure of the first download leaves the second one's bytes in place.
    await load('a', download);
    expect(download).toHaveBeenCalledTimes(1);
  });
});
