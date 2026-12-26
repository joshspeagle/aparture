// What the server still does for a client that has disconnected, as the browser
// does on Stop. The route runs behind a real HTTP server, and the model provider
// is mocked at the network edge.

import http from 'node:http';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../lib/llm/providerPost.js', () => ({ providerPost: vi.fn() }));

import { providerPost } from '../../lib/llm/providerPost.js';
import checkBriefing from '../../pages/api/check-briefing.js';

const reply = (value) =>
  Response.json({
    candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }],
  });

let server;
let handled; // one promise per request the server got

beforeEach(async () => {
  vi.stubEnv('ACCESS_PASSWORD', 'pw');
  vi.stubEnv('GOOGLE_AI_API_KEY', 'k');
  for (const method of ['log', 'warn', 'error']) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
  handled = [];
  providerPost.mockReset();
  server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    // The parts of Next.js that the routes use.
    res.status = (code) => Object.assign(res, { statusCode: code });
    res.json = (value) => res.end(JSON.stringify(value));
    req.body = JSON.parse(Buffer.concat(chunks));
    handled.push(checkBriefing(req, res));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const check = (signal) =>
  fetch(`http://127.0.0.1:${server.address().port}/api/check-briefing`, {
    method: 'POST',
    body: JSON.stringify({
      password: 'pw',
      provider: 'google',
      model: 'gemini-helium',
      briefing: { executiveSummary: 'e' },
      papers: [{ arxivId: '2601.00001', title: 'T' }],
    }),
    signal,
  });

/** A provider call that ends only when its client gives up. `onCall` gets its signal. */
const hang =
  (onCall) =>
  (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      onCall(signal);
      signal.addEventListener('abort', () => reject(signal.reason));
    });

describe('after the client disconnects', () => {
  it('a running model call is closed, and no other call follows it', async () => {
    let signal;
    providerPost.mockImplementation(hang((given) => (signal = given)));
    const stop = new AbortController();
    const stopped = check(stop.signal).catch((err) => err.name);
    await vi.waitFor(() => expect(signal).toBeDefined());
    stop.abort();
    expect(await stopped).toBe('AbortError');
    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    await Promise.all(handled);
    expect(providerPost).toHaveBeenCalledTimes(1);
  });

  it('a correction that Stop ended is closed, and nothing is reported as a failure', async () => {
    let correcting;
    providerPost
      .mockImplementationOnce(async () => reply({ verdict: 'NO' }))
      .mockImplementationOnce(hang((given) => (correcting = given)));
    const stop = new AbortController();
    const stopped = check(stop.signal).catch((err) => err.name);
    await vi.waitFor(() => expect(correcting).toBeDefined());
    stop.abort();
    await stopped;
    await vi.waitFor(() => expect(correcting.aborted).toBe(true));
    await Promise.all(handled);
    expect(providerPost).toHaveBeenCalledTimes(2);
    expect(console.warn).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });
});
