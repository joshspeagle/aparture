import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { callModel } from '../../../lib/llm/callModel.js';
import { ProviderError } from '../../../lib/llm/ProviderError.js';
import { startProviderServer } from '../../helpers/providerServer.js';

let stopServer = null;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  await stopServer?.();
  stopServer = null;
  vi.restoreAllMocks();
});

async function serve(reply) {
  stopServer = await startProviderServer(reply);
}

const respondWith = ({ status = 200, headers = {}, body = '' }) =>
  serve((_req, res) => {
    res.writeHead(status, headers);
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  });

const ask = (provider, extra = {}, options = {}) =>
  callModel(
    { provider, model: 'test-model', prompt: 'hi', apiKey: 'k', ...extra },
    { mode: 'live', ...options }
  );

const failureOf = (promise) =>
  promise.then(
    () => {
      throw new Error('expected the call to fail');
    },
    (err) => err
  );

describe('callModel error path — ProviderError with status + retryAfterMs', () => {
  it('reads retryAfterMs from the Retry-After header (Anthropic)', async () => {
    await respondWith({
      status: 429,
      headers: { 'retry-after': '45' },
      body: '{"type":"error","error":{"type":"rate_limit_error","message":"too many"}}',
    });
    const err = await failureOf(ask('anthropic'));
    expect(err).toBeInstanceOf(ProviderError);
    expect(err).toMatchObject({ provider: 'anthropic', status: 429, retryAfterMs: 45000 });
    expect(err.providerErrorBody).toContain('rate_limit_error');
  });

  it('reads retryAfterMs from the RetryInfo body (Google)', async () => {
    await respondWith({
      status: 429,
      body: {
        error: {
          status: 'RESOURCE_EXHAUSTED',
          details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '23s' }],
        },
      },
    });
    const err = await failureOf(ask('google'));
    expect(err).toBeInstanceOf(ProviderError);
    expect(err).toMatchObject({ provider: 'google', status: 429, retryAfterMs: 23000 });
  });

  it('leaves retryAfterMs null when the provider gives no hint', async () => {
    await respondWith({ status: 503, body: '{"error":"service unavailable"}' });
    const err = await failureOf(ask('openai'));
    expect(err).toBeInstanceOf(ProviderError);
    expect(err).toMatchObject({ provider: 'openai', status: 503, retryAfterMs: null });
  });
});

describe('callModel — an exhausted quota is told from a rate limit', () => {
  const quotaFailure = (quotaId) => ({
    error: {
      code: 429,
      status: 'RESOURCE_EXHAUSTED',
      message: 'You exceeded your current quota.',
      details: [
        { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId }] },
        { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '41s' },
      ],
    },
  });
  const openaiError = (code) => ({ error: { message: 'm', type: code, code } });

  it.each([
    [
      'Google, requests per day',
      'google',
      { body: quotaFailure('GenerateRequestsPerDayPerProjectPerModel-FreeTier') },
      'QUOTA_EXHAUSTED',
    ],
    [
      'Google, requests per minute',
      'google',
      { body: quotaFailure('GenerateRequestsPerMinutePerProjectPerModel-FreeTier') },
      null,
    ],
    [
      'OpenAI, empty balance',
      'openai',
      { body: openaiError('insufficient_quota') },
      'QUOTA_EXHAUSTED',
    ],
    ['OpenAI, requests per minute', 'openai', { body: openaiError('rate_limit_exceeded') }, null],
    [
      'Anthropic, monthly spend limit',
      'anthropic',
      {
        body: {
          error: {
            type: 'rate_limit_error',
            message: 'm',
            details: { error_code: 'enforced_spend_limit_reached' },
          },
        },
      },
      'QUOTA_EXHAUSTED',
    ],
    [
      'a wait of an hour',
      'anthropic',
      { headers: { 'retry-after': '3600' }, body: { error: { type: 'rate_limit_error' } } },
      'QUOTA_EXHAUSTED',
    ],
    ['a refused key', 'anthropic', { status: 401, body: '{}' }, 'ACCOUNT_REJECTED'],
    [
      'an invalid Google key, reported as a 400',
      'google',
      { status: 400, body: { error: { details: [{ reason: 'API_KEY_INVALID' }] } } },
      'ACCOUNT_REJECTED',
    ],
    [
      'a bad request',
      'google',
      { status: 400, body: { error: { message: 'invalid argument' } } },
      null,
    ],
  ])('%s', async (_label, provider, response, code) => {
    await respondWith({ status: 429, ...response });
    expect((await failureOf(ask(provider))).code).toBe(code);
  });
});

describe('callModel — how long a call may take', () => {
  const DISPATCHER = Symbol.for('undici.globalDispatcher.1');

  it("outlasts the limit of Node's fetch on waiting for response headers", async () => {
    await serve((_req, res) =>
      setTimeout(
        () => res.end(JSON.stringify({ content: [{ type: 'text', text: 'slow answer' }] })),
        2500
      )
    );
    // Shorten fetch's 300 s limit to show the failure this call used to have.
    await fetch('data:,').catch(() => {});
    const original = globalThis[DISPATCHER];
    globalThis[DISPATCHER] = new original.constructor({ headersTimeout: 500 });
    try {
      const { PROVIDERS } = await import('../../../lib/llm/providers.js');
      const viaFetch = await failureOf(fetch(PROVIDERS.anthropic.baseUrl, { method: 'POST' }));
      expect(viaFetch.cause?.code).toBe('UND_ERR_HEADERS_TIMEOUT');
      expect((await ask('anthropic')).text).toBe('slow answer');
    } finally {
      globalThis[DISPATCHER] = original;
    }
  }, 15_000);

  it('gives up at its own limit, says so, and closes the connection', async () => {
    let closed;
    const connectionClosed = new Promise((resolve) => (closed = resolve));
    await serve((_req, res) => res.on('close', closed)); // never answers
    const err = await failureOf(ask('google', {}, { timeoutMs: 200 }));
    expect(err).toMatchObject({ status: 504, code: 'MODEL_TIMEOUT' });
    expect(err.message).toMatch(/google: no reply within/);
    await connectionClosed;
  });

  it('fails on a status that a Response cannot hold', async () => {
    await respondWith({ status: 999, body: 'denied' });
    expect((await failureOf(ask('openai'))).message).toMatch(/HTTP status 999/);
  });

  it('asks for an uncompressed reply, with the key free of spaces and line breaks', async () => {
    let headers;
    await serve((req, res) => {
      headers = req.headers;
      res.end(JSON.stringify({ content: [{ type: 'text', text: 'hello' }] }));
    });
    await ask('anthropic', { apiKey: ' k\n' });
    expect(headers).toMatchObject({ 'accept-encoding': 'identity', 'x-api-key': 'k' });
  });

  it('names a dropped connection', async () => {
    await serve((req) => req.socket.destroy());
    expect((await failureOf(ask('openai'))).message).toBe('openai: connection failed (ECONNRESET)');
  });
});

describe('callModel — an unfinished or empty text reply is never passed on', () => {
  it.each([
    [
      'Anthropic',
      'anthropic',
      { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'This paper does' }] },
      'OUTPUT_TRUNCATED',
      /cut off at max_tokens/,
    ],
    [
      'Google, budget spent on thinking',
      'google',
      { candidates: [{ finishReason: 'MAX_TOKENS', content: {} }] },
      'OUTPUT_TRUNCATED',
      /cut off \(finishReason: MAX_TOKENS\)/,
    ],
    [
      'OpenAI',
      'openai',
      { choices: [{ finish_reason: 'length', message: { content: 'This paper does' } }] },
      'OUTPUT_TRUNCATED',
      /cut off \(finish_reason: length\)/,
    ],
    [
      'an empty reply',
      'google',
      { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: ' ' }] } }] },
      'UNUSABLE_REPLY',
      /the reply was empty/,
    ],
  ])('%s', async (_label, provider, body, code, message) => {
    await respondWith({ body });
    const err = await failureOf(ask(provider));
    expect(err).toMatchObject({ status: 502, code });
    expect(err.message).toMatch(message);
  });
});
