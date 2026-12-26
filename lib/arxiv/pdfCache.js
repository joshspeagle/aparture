// Keeps recently downloaded PDFs in the server's memory. A failed model call
// is retried by the client with a new request, and each arXiv download costs
// a 15 s slot, so the retry has to find the bytes that are already here.

const MAX_BYTES = 200_000_000;
const TTL_MS = 30 * 60_000;

/**
 * @param {{maxBytes?: number, ttlMs?: number}} [limits]
 * @returns {(url: string, download: (assertWanted: () => void) => Promise<Buffer>,
 *   signal?: AbortSignal) => Promise<Buffer>}
 *   Returns the kept bytes, or downloads them. Requests for a PDF that is
 *   still on its way share one download, and a failure is not kept. `download`
 *   calls assertWanted() before each step that it can still leave out. It
 *   throws once the signal of every request for this PDF has fired.
 */
export function createPdfCache({ maxBytes = MAX_BYTES, ttlMs = TTL_MS } = {}) {
  // Least recently used first. A download in progress has size 0.
  const entries = new Map();

  // Leaves a newer entry for the same PDF in place.
  const drop = (url, entry) => {
    clearTimeout(entry.timer);
    if (entries.get(url) === entry) entries.delete(url);
  };

  return async function load(url, download, signal) {
    const hit = entries.get(url);
    if (hit) {
      entries.delete(url);
      entries.set(url, hit);
      hit.signals.push(signal);
      return hit.pdf;
    }

    const signals = [signal];
    const assertWanted = () => {
      if (!signals.every((s) => s?.aborted)) return;
      // This download now fails, which can take a while (Playwright closes its
      // browser first), so a request from here on starts its own.
      drop(url, entry);
      signal.throwIfAborted();
    };
    const entry = { pdf: download(assertWanted), signals, size: 0, timer: null };
    entries.set(url, entry);
    let bytes;
    try {
      bytes = await entry.pdf;
    } catch (err) {
      drop(url, entry);
      throw err;
    }
    entry.size = bytes.byteLength;
    entry.timer = setTimeout(() => drop(url, entry), ttlMs);
    entry.timer.unref();

    let total = [...entries.values()].reduce((sum, { size }) => sum + size, 0);
    for (const [oldUrl, old] of [...entries]) {
      if (total <= maxBytes) break;
      if (old.size === 0) continue;
      drop(oldUrl, old);
      total -= old.size;
    }
    return bytes;
  };
}
