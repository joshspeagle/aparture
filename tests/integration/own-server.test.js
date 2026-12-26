import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import checkBriefing from '../../pages/api/check-briefing.js';
import namedModels from '../../pages/api/named-models.js';
import validateSetup from '../../pages/api/validate-setup.js';
import { callModel } from '../../lib/llm/callModel.js';
import { PROVIDERS } from '../../lib/llm/providers.js';
import { startProviderServer } from '../helpers/providerServer.js';

// A local server in place of vLLM, Ollama or LM Studio, and of OpenRouter, so
// that requests and errors run over real HTTP.
let closeProviders;
let reply;
let seen;

const record = (req, body) => {
  seen = { url: req.url, headers: req.headers, body: body && JSON.parse(body) };
};
const send = (res, status, body, headers = {}) => {
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
};
const answer =
  (content, promptTokens = 3000) =>
  (res) =>
    send(res, 200, {
      choices: [{ message: { content: JSON.stringify(content) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: promptTokens, completion_tokens: 30, cost: 0.002 },
    });

beforeAll(async () => {
  closeProviders = await startProviderServer((req, res, body) => {
    record(req, body);
    reply(res);
  });
});
afterAll(() => closeProviders());

beforeEach(() => {
  seen = null;
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubEnv('ACCESS_PASSWORD', 'test-pw');
  vi.stubEnv('APARTURE_LLM_URL', `${PROVIDERS['own-server'].baseUrl}/v1`);
  vi.stubEnv('APARTURE_LLM_CONTEXT', '32768');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function call(handler, req) {
  const out = { status: 200 };
  const res = {
    status: (code) => ((out.status = code), res),
    json: (body) => ((out.json = body), res),
  };
  await handler(req, res);
  return out;
}
const post = (handler, body) => call(handler, { method: 'POST', body });
const checkWith = (body) =>
  post(checkBriefing, {
    briefing: { executiveSummary: 'S.' },
    papers: [{ arxivId: '2612.00001', title: 'T', abstract: 'A' }],
    provider: 'own-server',
    model: 'own-server/qwen3.8:27b',
    ...body,
  });
const PASSED = { verdict: 'NO', justification: 'J.', flaggedClaims: [] };

describe('a route with a model on the user’s own server', () => {
  it('answers, without a key when none is set', async () => {
    reply = answer(PASSED);
    const { status, json } = await checkWith({ password: 'test-pw' });
    expect(status).toBe(200);
    expect(json).toMatchObject(PASSED);
    expect(seen.url).toBe('/own-server/v1/chat/completions');
    expect(seen.body.model).toBe('qwen3.8:27b');
    expect(seen.headers).not.toHaveProperty('authorization');
  });

  it('sends the key when one is set', async () => {
    vi.stubEnv('APARTURE_LLM_KEY', 'local-key');
    reply = answer(PASSED);
    await checkWith({ password: 'test-pw' });
    expect(seen.headers.authorization).toBe('Bearer local-key');
  });

  it.each([
    ['no password', {}],
    ['a key in place of the password', { apiKey: 'anything' }],
    ['a key and a wrong password', { apiKey: 'anything', password: 'wrong' }],
  ])('refuses %s', async (_, credentials) => {
    expect((await checkWith(credentials)).status).toBe(401);
    expect(seen).toBeNull();
  });

  it('names the missing address', async () => {
    vi.stubEnv('APARTURE_LLM_URL', '');
    const { status, json } = await checkWith({ password: 'test-pw' });
    expect(status).toBe(401);
    expect(json.error).toMatch(/set APARTURE_LLM_URL/);
  });
});

describe('a server that is not running', () => {
  it('is named on the first call', async () => {
    vi.stubEnv('APARTURE_LLM_URL', 'http://127.0.0.1:9/v1');
    const { json } = await checkWith({ password: 'test-pw' });
    expect(json).toMatchObject({ provider: 'own-server', code: 'ACCOUNT_REJECTED' });
    expect(json.error).toContain('nothing answers at http://127.0.0.1:9');
  });
});

describe('OpenRouter', () => {
  const input = { provider: 'openrouter', model: 'a/b', prompt: 'x', apiKey: 'sk-or-test' };

  it('uses OPENROUTER_API_KEY and reports the cost', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'sk-or-env');
    reply = answer(PASSED);
    const { json } = await checkWith({
      provider: 'openrouter',
      model: 'openrouter/meta/muse-ember-1.1',
      password: 'test-pw',
    });
    expect(seen.headers.authorization).toBe('Bearer sk-or-env');
    expect(seen.body).toMatchObject({
      model: 'meta/muse-ember-1.1',
      reasoning: { effort: 'high' },
    });
    expect(json.usage).toMatchObject([{ tokensIn: 3000, tokensOut: 30, cost: 0.002 }]);
  });

  it.each([
    ['no credit left', {}, 402, 'ACCOUNT_REJECTED'],
    ['credit held by calls in progress', { 'retry-after': '3' }, 429, null],
  ])('tells %s from the other case', async (_, headers, status, code) => {
    reply = (res) => send(res, 402, { error: { code: 402, message: 'Credits' } }, headers);
    expect(await callModel(input).catch((e) => e)).toMatchObject({ status, code });
  });
});

describe('the setup check of the user’s own server', () => {
  const check = async (model) =>
    (await post(validateSetup, { password: 'test-pw', slots: [{ slot: 'Grading', model }] })).json
      .results[0];

  it.each(['qwen3:8b', 'gemma4'])('finds %s', async (name) => {
    reply = (res) => send(res, 200, { data: [{ id: 'qwen3:8b' }, { id: 'gemma4:latest' }] });
    expect(await check(`own-server/${name}`)).toMatchObject({ ok: true, provider: 'own-server' });
    expect(seen.url).toBe('/own-server/v1/models');
  });

  it('lists what the server offers when the model is missing', async () => {
    reply = (res) => send(res, 200, { data: [{ id: 'qwen3:8b' }] });
    const result = await check('own-server/other');
    expect(result).toMatchObject({ ok: false, checks: { model: false } });
    expect(result.message).toContain('qwen3:8b');
  });
});

describe('the setup check at an address without /v1', () => {
  it.each([
    ['an error', (res) => send(res, 200, { error: 'Unexpected endpoint' })],
    ['a web page', (res) => res.end('<!doctype html>')],
  ])('names the likely cause when it gets %s', async (_, answerWith) => {
    reply = answerWith;
    const { json } = await post(validateSetup, {
      password: 'test-pw',
      slots: [{ slot: 'Grading', model: 'own-server/a' }],
    });
    expect(json.results[0]).toMatchObject({ ok: false });
    expect(json.results[0].message).toContain('/v1');
  });
});

describe('GET /api/named-models', () => {
  const get = (password) =>
    call(namedModels, { method: 'GET', headers: { 'x-aparture-password': password } });

  it('lists the named models and nothing else of the settings', async () => {
    vi.stubEnv('APARTURE_LLM_MODELS', ' qwen3:8b, ,gemma4 ');
    vi.stubEnv('APARTURE_OPENROUTER_MODELS', 'qwen/qwen4-max');
    expect((await get('test-pw')).json).toEqual({
      models: ['own-server/qwen3:8b', 'own-server/gemma4', 'openrouter/qwen/qwen4-max'],
    });
  });

  it('needs the password', async () => {
    expect((await get('wrong')).status).toBe(401);
  });
});
