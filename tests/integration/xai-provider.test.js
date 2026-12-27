import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import checkBriefing from '../../pages/api/check-briefing.js';
import validateSetup from '../../pages/api/validate-setup.js';
import { callModel } from '../../lib/llm/callModel.js';
import { ProviderError } from '../../lib/llm/ProviderError.js';
import { RefusalError } from '../../lib/llm/RefusalError.js';
import { startProviderServer } from '../helpers/providerServer.js';

// A local server in place of the Grok API, so that the request and the error
// paths run over real HTTP.
let closeServer;
let reply;
let seen;

beforeAll(async () => {
  closeServer = await startProviderServer((req, res, body) => {
    seen = { headers: req.headers, body: JSON.parse(body) };
    reply(res);
  });
});
afterAll(() => closeServer());

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const input = { provider: 'xai', model: 'grok-4.7', prompt: 'Analyze.', apiKey: 'xai-test' };
const failWith = (status, headers, body) => (res) => {
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
};

describe('callModel with xAI', () => {
  it('sends the prompt and returns the parsed answer', async () => {
    reply = (res) => {
      res.end(
        JSON.stringify({
          status: 'completed',
          output: [{ type: 'message', content: [{ type: 'output_text', text: '{"ok":true}' }] }],
          usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
        })
      );
    };
    const result = await callModel({
      ...input,
      structuredOutput: { name: 'x', schema: { type: 'object' } },
    });
    expect(result).toMatchObject({ structured: { ok: true }, tokensIn: 10, tokensOut: 5 });
    expect(seen.headers.authorization).toBe('Bearer xai-test');
    expect(seen.body.input[0].content).toEqual([{ type: 'input_text', text: 'Analyze.' }]);
  });

  it('carries the status and Retry-After of a rate limit', async () => {
    reply = failWith(429, { 'retry-after': '7' }, { code: 'slow_down', error: 'Slow down.' });
    const err = await callModel(input).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err).toMatchObject({ provider: 'xai', status: 429, retryAfterMs: 7000 });
  });

  it('treats a declined prompt as a refusal', async () => {
    reply = failWith(403, {}, { error: 'Content violates usage guidelines.' });
    expect(await callModel(input).catch((e) => e)).toBeInstanceOf(RefusalError);
  });

  it.each([
    [
      403,
      'Your team t-1 has either used all available credits or reached its monthly spending limit.',
      'QUOTA_EXHAUSTED',
    ],
    [400, 'Incorrect API key provided.', 'ACCOUNT_REJECTED'],
    [401, 'No credentials presented.', 'ACCOUNT_REJECTED'],
    [404, 'The model grok-9 does not exist.', 'ACCOUNT_REJECTED'],
    [403, 'Your team is blocked.', 'ACCOUNT_REJECTED'],
    [403, 'The API key does not have access to model grok-4.7.', 'ACCOUNT_REJECTED'],
    // The wording may be a refusal we do not know, so one paper must not end the stage.
    [403, 'Your request was denied.', null],
    [403, 'Blocked by policy. Team: t-1, API key ID: k-1, Model: grok-4.7', null],
    [400, 'Invalid argument.', null],
    [429, 'Too many requests.', null],
  ])('classifies HTTP %i "%s"', async (status, error, code) => {
    reply = failWith(status, {}, { code: 'x', error });
    const err = await callModel(input).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.code).toBe(code);
  });
});

it('sends nothing when the caller has given up', async () => {
  seen = null;
  const signal = AbortSignal.abort();
  const err = await callModel(input, { mode: 'live', signal }).catch((e) => e);
  expect(err.name).toBe('AbortError');
  expect(seen).toBeNull();
});

describe('routes with a Grok model', () => {
  beforeEach(() => {
    vi.stubEnv('ACCESS_PASSWORD', 'test-pw');
    vi.stubEnv('XAI_API_KEY', 'xai-from-env');
  });
  afterEach(() => vi.unstubAllEnvs());

  async function post(handler, body) {
    const out = { status: 200 };
    const res = {
      status: (code) => ((out.status = code), res),
      json: (json) => ((out.json = json), res),
    };
    await handler({ method: 'POST', body: { password: 'test-pw', ...body } }, res);
    return out;
  }
  const check = () =>
    post(checkBriefing, {
      briefing: { executiveSummary: 'S.' },
      papers: [{ arxivId: '2504.00001', title: 'T', abstract: 'A' }],
      provider: 'xai',
      model: 'grok-4.7',
    });

  it('uses XAI_API_KEY for a password login', async () => {
    reply = failWith(429, { 'retry-after': '3' }, { error: 'Slow down.' });
    const { status, json } = await check();
    expect(seen.headers.authorization).toBe('Bearer xai-from-env');
    expect(status).toBe(429);
    expect(json).toMatchObject({ provider: 'xai', retryAfterMs: 3000 });
  });

  it('returns the checked answer, and counts the reasoning as output', async () => {
    const verdict = { verdict: 'NO', justification: 'J.', flaggedClaims: [] };
    const text = JSON.stringify(verdict);
    reply = (res) =>
      res.end(
        JSON.stringify({
          status: 'completed',
          output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
          usage: { input_tokens: 10, output_tokens: 5, total_tokens: 25 },
        })
      );
    const { status, json } = await check();
    expect(status).toBe(200);
    expect(json).toMatchObject(verdict);
    expect(json.usage).toMatchObject([{ tokensIn: 10, tokensOut: 15 }]);
  });

  it('names the missing key', async () => {
    vi.stubEnv('XAI_API_KEY', '');
    expect((await check()).json.error).toMatch(/set XAI_API_KEY in \.env\.local/);
    const slots = [{ slot: 'Grading', model: 'grok-4.3' }];
    const { json } = await post(validateSetup, { slots });
    expect(json.results[0].message).toMatch(/set XAI_API_KEY in \.env\.local/);
  });

  it('checks the setup with the server key', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200 }))
    );
    const { json } = await post(validateSetup, { slots: [{ slot: 'Reading', model: 'grok-4.7' }] });
    expect(json.results[0]).toMatchObject({ provider: 'xai', ok: true });
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer xai-from-env');
  });
});
