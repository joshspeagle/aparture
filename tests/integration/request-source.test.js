// proxy.js in front of the API routes. Next.js is not needed: the test hands
// each request to proxy() and then, when it passes, to the real handler.

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { proxy } from '../../proxy.js';
import nextConfig from '../../next.config.mjs';
import analyzePdf from '../../pages/api/analyze-pdf.js';

const { Headers } = globalThis;
const JSON_TYPE = { 'content-type': 'application/json' };

// The status that proxy.js answers with, or 'passed' when the route runs.
function send(headers, method = 'POST') {
  const reply = proxy({ method, headers: new Headers(headers) });
  return reply ? reply.status : 'passed';
}

describe('requests from another web page', () => {
  beforeEach(() => {
    process.env.ACCESS_PASSWORD = 'correct horse';
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('a form on another site cannot start a PDF download', async () => {
    const outbound = vi.fn(async () => new Response('{}', { status: 400 }));
    vi.stubGlobal('fetch', outbound);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const res = {
      status: () => res,
      json: () => res,
    };
    // The body has a key of the right shape, so the handler alone lets it in.
    const body = {
      apiKey: `AIza${'x'.repeat(35)}`,
      model: 'gemini-3.8-flash',
      pdfUrl: 'https://arxiv.org/pdf/2612.00001',
    };
    const reply = proxy({
      method: 'POST',
      headers: new Headers({
        host: 'localhost:3000',
        origin: 'https://evil.example',
        'content-type': 'application/x-www-form-urlencoded',
      }),
    });
    if (!reply) await analyzePdf({ method: 'POST', headers: {}, body }, res);

    expect(outbound).not.toHaveBeenCalled();
    expect(reply.status).toBe(403);
    expect(await reply.json()).toEqual({ error: expect.stringMatching(/another site/) });
  });

  it.each([
    ['another site', { host: 'localhost:3000', origin: 'https://evil.example' }],
    ['another port on this machine', { host: 'localhost:3000', origin: 'http://localhost:5173' }],
    ['a sandboxed frame', { host: 'localhost:3000', origin: 'null' }],
    ['a request with an Origin and no Host', { origin: 'http://localhost:3000' }],
    ['a page that sends Sec-Fetch-Site alone', { 'sec-fetch-site': 'cross-site' }],
    ['a sibling subdomain', { 'sec-fetch-site': 'same-site' }],
  ])('refuses %s', (_, headers) => {
    expect(send({ ...headers, ...JSON_TYPE })).toBe(403);
    expect(send(headers, 'GET')).toBe(403);
  });

  it('refuses a body that is not JSON, which a plain form can send', () => {
    expect(send({ 'content-type': 'text/plain' })).toBe(415);
    expect(send({}, 'PATCH')).toBe(415);
    expect(send({}, 'PUT')).toBe(415);
  });
});

describe('requests that must keep working', () => {
  it.each([
    ['127.0.0.1 at any port', { host: '127.0.0.1:3001', origin: 'http://127.0.0.1:3001' }],
    ['localhost at any port', { host: 'localhost:8080', origin: 'http://localhost:8080' }],
    ['a LAN address', { host: '192.168.1.5:3000', origin: 'http://192.168.1.5:3000' }],
    ['a hosted deployment', { host: 'app.example.org', origin: 'https://app.example.org' }],
    [
      'a Host with the default port',
      { host: 'app.example.org:443', origin: 'https://app.example.org' },
    ],
    [
      'a reverse proxy that rewrites Host and forwards the public name',
      {
        host: 'localhost:3000',
        'x-forwarded-host': 'app.example.org, inner',
        origin: 'http://app.example.org',
      },
    ],
    [
      'a reverse proxy that rewrites Host and forwards nothing',
      {
        host: 'localhost:3000',
        origin: 'https://app.example.org',
        'sec-fetch-site': 'same-origin',
      },
    ],
    ['a script', { host: 'localhost:3000' }],
  ])('passes %s', (_, headers) => {
    expect(send({ ...headers, 'content-type': 'application/json; charset=utf-8' })).toBe('passed');
    expect(send(headers, 'GET')).toBe('passed');
    expect(send(headers, 'DELETE')).toBe('passed');
  });

  it('passes a route opened from the address bar', () => {
    expect(send({ host: 'localhost:3000', 'sec-fetch-site': 'none' }, 'GET')).toBe('passed');
  });
});

describe('request bodies', () => {
  it('pass proxy.js up to the largest route limit', () => {
    const dir = path.resolve(__dirname, '../../pages/api');
    const limits = readdirSync(dir, { recursive: true })
      .filter((file) => file.endsWith('.js'))
      .flatMap((file) => [
        ...readFileSync(path.join(dir, file), 'utf8').matchAll(/sizeLimit: '(\d+)mb'/g),
      ])
      .map((match) => Number(match[1]));
    const buffered = parseInt(nextConfig.experimental.proxyClientMaxBodySize, 10);
    expect(buffered).toBeGreaterThan(Math.max(...limits));
  });
});
