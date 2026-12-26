import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../lib/llm/pdfPages.js', () => ({ pdfToParts: vi.fn() }));

import { pdfToParts } from '../../../../lib/llm/pdfPages.js';
import {
  buildOpenRouterRequest,
  buildOwnServerRequest,
  parseOpenRouterResponse,
  parseOwnServerResponse,
  readOpenRouterRefusal,
} from '../../../../lib/llm/structured/chatCompletions.js';
import { ProviderError } from '../../../../lib/llm/ProviderError.js';
import { RefusalError } from '../../../../lib/llm/RefusalError.js';

const structuredOutput = {
  name: 'verdict',
  schema: {
    type: 'object',
    required: ['ok'],
    additionalProperties: false,
    properties: { ok: { type: 'boolean' } },
  },
};
const SPARK = 'meta/muse-spark-1.3';
const reply = (content, extra = {}) => ({
  model: 'm',
  choices: [{ message: { content }, finish_reason: 'stop', ...extra }],
  usage: { prompt_tokens: 100, completion_tokens: 20 },
});
const thrownBy = (fn) => {
  try {
    fn();
  } catch (err) {
    return err;
  }
  throw new Error('nothing was thrown');
};

beforeEach(() => {
  vi.stubEnv('APARTURE_LLM_URL', 'http://localhost:11434/v1/');
  vi.stubEnv('APARTURE_LLM_CONTEXT', '32768');
  pdfToParts.mockReset().mockResolvedValue([{ text: 'Page' }, { image: 'data:image/jpeg,A' }]);
});
afterEach(() => vi.unstubAllEnvs());

describe('buildOpenRouterRequest', () => {
  it('asks only hosts that keep nothing for training and enforce the schema', async () => {
    const { url, body } = await buildOpenRouterRequest({
      model: SPARK,
      prompt: 'Judge.',
      structuredOutput,
    });
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(body.provider).toEqual({ data_collection: 'deny', require_parameters: true });
    expect(body.response_format.json_schema.schema).toEqual(structuredOutput.schema);
    expect(body.messages[0].content).toMatch(/^Judge\.\n\n.*JSON Schema/s);
  });

  it('limits the reply and the reasoning of a registered model', async () => {
    const { body } = await buildOpenRouterRequest({ model: SPARK, prompt: 'x' });
    expect(body).toMatchObject({ max_tokens: 64_000, reasoning: { effort: 'high' } });
    const light = await buildOpenRouterRequest({ model: SPARK, prompt: 'x', lightThinking: true });
    expect(light.body.reasoning.effort).toBe('low');
  });

  it('sends a model named by the user its text and nothing it may not accept', async () => {
    const { body } = await buildOpenRouterRequest({ model: 'a/b', prompt: 'x', pdfBase64: 'JV' });
    expect(Object.keys(body).sort()).toEqual(['messages', 'model', 'provider']);
    expect(pdfToParts.mock.calls[0][1].maxImages).toBe(0);
  });

  it('leaves the reasoning of DeepSeek at its default', async () => {
    const model = 'deepseek/deepseek-v4.1-flash-1214';
    const { body } = await buildOpenRouterRequest({ model, prompt: 'x' });
    expect(body.max_tokens).toBe(64_000);
    expect(body).not.toHaveProperty('reasoning');
  });

  it('puts the pages of a PDF before the prompt', async () => {
    const { body } = await buildOpenRouterRequest({ model: SPARK, prompt: 'x', pdfBase64: 'JV' });
    expect(body.messages[0].content).toEqual([
      { type: 'text', text: 'Page' },
      { type: 'image_url', image_url: { url: 'data:image/jpeg,A' } },
      { type: 'text', text: 'x' },
    ]);
  });
});

describe('buildOwnServerRequest', () => {
  const build = (input) => buildOwnServerRequest({ model: 'qwen', prompt: 'x', ...input });

  it('goes to the address in the settings', async () => {
    const { url, body } = await build();
    expect(url).toBe('http://localhost:11434/v1/chat/completions');
    expect(body).toEqual({ model: 'qwen', messages: [{ role: 'user', content: 'x' }] });
  });

  it('sends page pictures only when asked to', async () => {
    await build({ pdfBase64: 'JV' });
    expect(pdfToParts.mock.calls[0][1].maxImages).toBe(0);
    vi.stubEnv('APARTURE_LLM_IMAGES', '12');
    await build({ pdfBase64: 'JV' });
    expect(pdfToParts.mock.calls[1][1].maxImages).toBe(12);
  });

  it('refuses a prompt that does not fit with its reply, and names the setting', async () => {
    const prompt = 'word '.repeat(1000); // about 1,250 tokens, and 2,000 for the reply
    vi.stubEnv('APARTURE_LLM_CONTEXT', '3249');
    const err = await build({ prompt }).catch((e) => e);
    expect(err).toMatchObject({ provider: 'own-server', status: 413 });
    expect(err.message).toMatch(/about 3250 tokens.*3249.*APARTURE_LLM_CONTEXT/);
    vi.stubEnv('APARTURE_LLM_CONTEXT', '3250');
    await expect(build({ prompt })).resolves.toMatchObject({ textTokens: 1250, context: 3250 });
  });

  it.each([
    ['APARTURE_LLM_CONTEXT', ''],
    ['APARTURE_LLM_CONTEXT', '32k'],
    ['APARTURE_LLM_IMAGES', 'all'],
    ['APARTURE_LLM_URL', 'localhost:11434'],
    ['APARTURE_LLM_URL', 'http://user:secret@localhost/v1'],
  ])('refuses %s=%s, and names it', async (name, value) => {
    vi.stubEnv(name, value);
    const err = await build().catch((e) => e);
    expect(err).toMatchObject({ provider: 'own-server', status: 400 });
    expect(err.message).toContain(name);
    expect(err.message).not.toContain('secret');
  });

  it('counts page pictures toward the context', async () => {
    vi.stubEnv('APARTURE_LLM_CONTEXT', '3400');
    expect((await build({ pdfBase64: 'JV' }).catch((e) => e)).status).toBe(413);
  });
});

describe('replies', () => {
  const structured = { expectStructured: true };

  it('returns the text, the structured answer and what OpenRouter charged', () => {
    const response = reply('{"ok":true}');
    response.usage.cost = 0.0012;
    expect(parseOpenRouterResponse(response, structured)).toEqual({
      text: '{"ok":true}',
      structured: { ok: true },
      tokensIn: 100,
      tokensOut: 20,
      cost: 0.0012,
    });
  });

  it.each([
    ['a code fence', '```json\n{"ok":true}\n```'],
    ['reasoning', '<think>Is {this} ok?</think>\n{"ok":true}'],
    ['reasoning whose start is in the template', 'Is {this} ok?\n</think>\n\n{"ok":true}'],
  ])('reads JSON inside %s', (_, content) => {
    expect(parseOwnServerResponse(reply(content), structured).structured).toEqual({ ok: true });
  });

  it('leaves the strings of a clean answer alone', () => {
    const answer = { note: 'use ```json fences``` and </think>' };
    const { structured: read } = parseOwnServerResponse(reply(JSON.stringify(answer)), structured);
    expect(read).toEqual(answer);
  });

  it('joins an answer that comes in parts', () => {
    const parts = [{ type: 'thinking' }, { type: 'text', text: '{"ok":' }, { text: 'true}' }];
    expect(parseOwnServerResponse(reply(parts), structured).structured).toEqual({ ok: true });
  });

  it('drops the reasoning from a plain answer', () => {
    expect(parseOwnServerResponse(reply('<think>Hm.</think>\nThe summary.')).text).toBe(
      'The summary.'
    );
  });

  it('asks again for a reply without JSON', () => {
    const err = thrownBy(() => parseOwnServerResponse(reply('Sure!'), structured));
    expect(err).toMatchObject({ provider: 'own-server', code: 'UNUSABLE_REPLY' });
  });

  it('names the provider of a reply that was cut off', () => {
    const cut = reply('{"ok"', { finish_reason: 'length' });
    const err = thrownBy(() => parseOwnServerResponse(cut, structured));
    expect(err).toMatchObject({ provider: 'own-server', code: 'OUTPUT_TRUNCATED' });
  });

  it.each([
    [{ error: { code: 429, message: 'Slow down' } }, 429, null],
    [{ error: { code: '429', message: 'Slow down' } }, 429, null],
    [{ error: { code: 402, message: 'Insufficient credits' } }, 402, 'ACCOUNT_REJECTED'],
    [{ choices: [{ error: { code: 'x', message: 'Host failed' } }] }, 502, null],
    [{ error: 'Unexpected endpoint' }, 502, null],
  ])('reads a failure inside an HTTP 200: %j', (response, status, code) => {
    const err = thrownBy(() => parseOpenRouterResponse(response));
    expect(err).toBeInstanceOf(ProviderError);
    expect(err).toMatchObject({ provider: 'openrouter', status, code });
    expect(err.message).toMatch(/^openrouter: (Slow down|Insuff|Host failed|Unexpected endpoint)/);
  });

  it("takes only OpenRouter's flag for a refusal", () => {
    const flagged = { error: { code: 403, message: 'No', metadata: { reasons: ['x'] } } };
    expect(thrownBy(() => parseOpenRouterResponse(flagged))).toBeInstanceOf(RefusalError);
    expect(thrownBy(() => parseOwnServerResponse(flagged))).toMatchObject({
      name: 'ProviderError',
      provider: 'own-server',
    });
  });
});

describe('a prompt that the server cut', () => {
  const request = { textTokens: 10_000, context: 16_000 };
  const read = (prompt_tokens, completion_tokens) => ({
    ...reply('ok'),
    usage: { prompt_tokens, completion_tokens },
  });

  it('discards the answer', () => {
    const err = thrownBy(() => parseOwnServerResponse(read(7000, 20), { request }));
    expect(err).toMatchObject({ provider: 'own-server', status: 413 });
    expect(err.message).toMatch(/read 7000 tokens of a prompt of about 10000/);
  });

  // Dense text has more tokens than the estimate, so a cut shows only here. The
  // code keeps a paper whose reply never ends from coming back on every run.
  it('discards an answer that fills the context', () => {
    const err = thrownBy(() => parseOwnServerResponse(read(15_990, 10), { request }));
    expect(err).toMatchObject({ provider: 'own-server', code: 'OUTPUT_TRUNCATED' });
    expect(err.message).toMatch(/16000 tokens/);
  });

  // English prose has at most about 5 characters per token, or 80% of the estimate.
  it.each([[10_000], [8000], [undefined]])('accepts one that counted %s tokens', (tokens) => {
    expect(parseOwnServerResponse(read(tokens), { request }).text).toBe('ok');
  });
});

describe('readOpenRouterRefusal', () => {
  const body = (error) => JSON.stringify({ error });

  it('recognizes a flagged prompt', () => {
    const flagged = { code: 403, message: 'Flagged', metadata: { reasons: ['x'] } };
    expect(readOpenRouterRefusal(body(flagged), 'm')).toBeInstanceOf(RefusalError);
  });

  it.each([
    body({ code: 403, message: 'No permission' }),
    body({ code: 403, message: 'Key', metadata: { reasons: [] } }),
    'not JSON',
    '{}',
  ])('leaves other failures alone: %s', (raw) => expect(readOpenRouterRefusal(raw)).toBeNull());
});
