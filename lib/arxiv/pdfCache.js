// Keeps recently downloaded PDFs in the server's memory. A failed model call
// is retried by the client with a new request, and each arXiv download costs
// a 15 s slot, so the retry has to find the bytes that are already here.

const MAX_BYTES = 200_000_000;
const TTL_MS = 30 * 60_000;

/**
 * @param {{maxBytes?: number, ttlMs?: number}} [limits]
 * @returns {(url: string, download: () => Promise<Buffer>) => Promise<Buffer>}
 *   Returns the kept bytes, or downloads them. Requests for a PDF that is
 *   still on its way share one download, and a failure is not kept.
 */
export function createPdfCache({ maxBytes = MAX_BYTES, ttlMs = TTL_MS } = {}) {
  // Least recently used first. A download in progress has size 0.
  const entries = new Map();

  const drop = (url) => {
    clearTimeout(entries.get(url)?.timer);
    entries.delete(url);
  };

  return async function load(url, download) {
    const hit = entries.get(url);
    if (hit) {
      entries.delete(url);
      entries.set(url, hit);
      return hit.pdf;
    }

    const entry = { pdf: download(), size: 0, timer: null };
    entries.set(url, entry);
    let bytes;
    try {
      bytes = await entry.pdf;
    } catch (err) {
      drop(url);
      throw err;
    }
    entry.size = bytes.byteLength;
    entry.timer = setTimeout(() => drop(url), ttlMs);
    entry.timer.unref();

    let total = [...entries.values()].reduce((sum, { size }) => sum + size, 0);
    for (const [oldUrl, { size }] of [...entries]) {
      if (total <= maxBytes) break;
      if (size === 0) continue;
      drop(oldUrl);
      total -= size;
    }
    return bytes;
  };
}
