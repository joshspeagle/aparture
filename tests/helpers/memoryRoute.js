import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { vi } from 'vitest';
import handler from '../../pages/api/memory.js';

/**
 * Answers the pages' requests with the real /api/memory, on a memory folder and a
 * reports folder of their own. `other(url, body)` answers any other address.
 */
export function serveMemory(other) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aparture-pages-'));
  const file = (...names) => path.join(root, ...names);
  vi.stubEnv('ACCESS_PASSWORD', 'pw');
  vi.stubEnv('APARTURE_MEMORY_DIR', file('memory'));
  vi.stubEnv('APARTURE_REPORTS_DIR', file('reports'));
  vi.spyOn(global, 'fetch').mockImplementation(async (url, { method = 'GET', headers, body }) => {
    const input = body && JSON.parse(body);
    if (!url.startsWith('/api/memory')) return { ok: true, json: async () => other(url, input) };
    const answer = {};
    const res = {
      status: (code) => Object.assign(res, { code }),
      json: (data) => Object.assign(answer, JSON.parse(JSON.stringify(data))),
    };
    const query = Object.fromEntries(new URL(url, 'http://localhost').searchParams);
    await handler({ method, headers, query, body: input }, res);
    return { ok: res.code === 200, status: res.code, json: async () => answer };
  });
  return {
    file,
    read: (...names) => fs.readFileSync(file(...names), 'utf8'),
    write(name, content) {
      fs.mkdirSync(path.dirname(file(name)), { recursive: true });
      fs.writeFileSync(file(name), typeof content === 'string' ? content : JSON.stringify(content));
    },
    close() {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}
