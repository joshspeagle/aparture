// What the server still does for a client that has disconnected, as the browser
// does on Stop. The routes run behind a real HTTP server, and arXiv and the
// model provider are mocked at the network edge.

import http from 'node:http';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { SPACING_MS } = vi.hoisted(() => ({ SPACING_MS: 150 }));
vi.mock('../../lib/arxiv/spacing.js', async (original) => ({
  ...(await original()),
  ARXIV_PAGE_DELAY_MS: SPACING_MS,
}));
vi.mock('../../lib/llm/providerPost.js', () => ({ providerPost: vi.fn() }));

import { providerPost } from '../../lib/llm/providerPost.js';
import analyzePdf from '../../pages/api/analyze-pdf.js';
import quickFilter from '../../pages/api/quick-filter.js';
import synthesize from '../../pages/api/synthesize.js';

const ROUTES = {
  '/api/analyze-pdf': analyzePdf,
  '/api/quick-filter': quickFilter,
  '/api/synthesize': synthesize,
};
const FIELDS = ['summary', 'keyFindings', 'methodology', 'limitations', 'relevanceAssessment'];
const analysis = Object.fromEntries(FIELDS.map((field) => [field, 'Text.']));
const reply = (value) =>
  Response.json({
    candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }],
  });

const realFetch = globalThis.fetch;
let server;
let handled; // one promise per request the server got
let downloads;

beforeEach(async () => {
  vi.stubEnv('ACCESS_PASSWORD', 'pw');
  vi.stubEnv('GOOGLE_AI_API_KEY', 'k');
  for (const method of ['log', 'warn', 'error']) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
  handled = [];
  downloads = [];
  vi.stubGlobal('fetch', async (url) => {
    downloads.push({ url, at: Date.now() });
    return new Response('%PDF-1.4');
  });
  providerPost
    .mockReset()
    .mockImplementation(async () => reply({ ...analysis, updatedScore: 7, keyFigure: null }));
  server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    // The parts of Next.js that the routes use.
    res.status = (code) => Object.assign(res, { statusCode: code });
    res.json = (value) => res.end(JSON.stringify(value));
    req.body = JSON.parse(Buffer.concat(chunks));
    handled.push(ROUTES[req.url](req, res));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const post = (path, body, signal) =>
  realFetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method: 'POST',
    body: JSON.stringify({ password: 'pw', model: 'gemini-3.8-flash', ...body }),
    signal,
  });
const readPdf = (url, signal) => post('/api/analyze-pdf', { pdfUrl: url }, signal);
const arxiv = (test, n) => `https://arxiv.org/pdf/26${test}.0000${n}`;

describe('after the client disconnects', () => {
  it('queued papers are neither downloaded nor read, and do not hold up the next run', async () => {
    const stop = new AbortController();
    const papers = [1, 2, 3, 4, 5].map((n) =>
      readPdf(arxiv('01', n), stop.signal).catch((err) => err.name)
    );
    await vi.waitFor(() => expect(downloads.length).toBeGreaterThan(0));
    await vi.waitFor(() => expect(handled).toHaveLength(5));
    const [started, called] = [downloads.length, providerPost.mock.calls.length];
    stop.abort();
    await Promise.allSettled(papers);

    const next = arxiv('01', 9);
    expect((await readPdf(next)).status).toBe(200);
    await Promise.all(handled);
    expect(downloads.slice(started).map((d) => d.url)).toEqual([next]);
    expect(downloads.at(-1).at - downloads.at(-2).at).toBeLessThan(2 * SPACING_MS);
    expect(providerPost.mock.calls.length).toBeLessThanOrEqual(called + 1);
  });

  it('a paper that another client still waits for is downloaded', async () => {
    const stop = new AbortController();
    readPdf(arxiv('02', 1)).catch(() => {});
    await vi.waitFor(() => expect(handled).toHaveLength(1));
    const shared = arxiv('02', 2);
    const stopped = readPdf(shared, stop.signal).catch((err) => err.name);
    await vi.waitFor(() => expect(handled).toHaveLength(2));
    const waiting = readPdf(shared);
    await vi.waitFor(() => expect(handled).toHaveLength(3));
    stop.abort();
    expect(await stopped).toBe('AbortError');
    expect((await waiting).status).toBe(200);
  });

  it('a running model call is closed, and no corrective call follows it', async () => {
    let signal;
    providerPost.mockImplementation(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          signal = options.signal;
          signal.addEventListener('abort', () => reject(signal.reason));
        })
    );
    const stop = new AbortController();
    const papers = [{ title: 'T', abstract: 'A' }];
    const stopped = post('/api/quick-filter', { papers }, stop.signal).catch((err) => err.name);
    await vi.waitFor(() => expect(signal).toBeDefined());
    stop.abort();
    await stopped;
    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    await Promise.all(handled);
    expect(providerPost).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      '/api/quick-filter',
      { papers: [{ title: 'T' }, { title: 'U' }] },
      { verdicts: [{ paperIndex: 2, verdict: 'YES', summary: 's', justification: 'j' }] },
    ],
    [
      '/api/synthesize',
      { profile: 'p', provider: 'google', papers: [{ arxivId: '2601.00001', title: 'T' }] },
      { executiveSummary: 'e', themes: [], papers: [] },
    ],
  ])('%s does not salvage a correction that Stop ended', async (path, body, incomplete) => {
    let correcting;
    providerPost
      .mockImplementationOnce(async () => reply(incomplete))
      .mockImplementationOnce(
        (_url, { signal }) =>
          new Promise((_resolve, reject) => {
            correcting = true;
            signal.addEventListener('abort', () => reject(signal.reason));
          })
      );
    const stop = new AbortController();
    const stopped = post(path, body, stop.signal).catch((err) => err.name);
    await vi.waitFor(() => expect(correcting).toBe(true));
    stop.abort();
    await stopped;
    await Promise.all(handled);
    expect(console.warn).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });
});
