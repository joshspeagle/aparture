import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../../lib/llm/pdfPages.js', () => ({ pdfToPages: vi.fn() }));

import { pdfToPages } from '../../../../lib/llm/pdfPages.js';
import {
  buildXaiRequest,
  parseXaiResponse,
  readXaiRefusal,
} from '../../../../lib/llm/structured/xai.js';
import { RefusalError } from '../../../../lib/llm/RefusalError.js';

const SCHEMA = {
  name: 'verdict',
  schema: {
    type: 'object',
    required: ['ok'],
    additionalProperties: false,
    properties: { ok: { type: 'boolean' } },
  },
};

const message = (...content) => ({ type: 'message', role: 'assistant', content });
const outputText = (text) => ({ type: 'output_text', text, annotations: [] });

describe('buildXaiRequest', () => {
  it('uses the Responses endpoint and stores nothing', async () => {
    const req = await buildXaiRequest({ model: 'grok-4.7', prompt: 'hi' });
    expect(req.url).toBe('https://api.grok.com/v1/responses');
    expect(req.body).toEqual({
      model: 'grok-4.7',
      input: [{ role: 'user', content: [{ type: 'input_text', text: 'hi' }] }],
      store: false,
    });
  });

  it('sends the schema as text.format', async () => {
    const { body } = await buildXaiRequest({
      model: 'grok-4.7',
      prompt: 'hi',
      structuredOutput: SCHEMA,
    });
    expect(body.text.format).toEqual({
      type: 'json_schema',
      name: 'verdict',
      schema: SCHEMA.schema,
    });
  });

  it('puts every page before the prompt and never attaches the file', async () => {
    pdfToPages.mockResolvedValue([
      { page: 1, text: 'Abstract', image: 'data:image/jpeg;base64,AAAA' },
      { page: 2, text: 'Appendix', image: null },
    ]);
    const { body } = await buildXaiRequest({
      model: 'grok-4.7',
      prompt: 'Analyze this paper.',
      pdfBase64: 'JVBERi0=',
    });
    const content = body.input[0].content;
    expect(content.map((c) => c.type)).toEqual([
      'input_text',
      'input_text',
      'input_image',
      'input_text',
      'input_text',
    ]);
    expect(content[1].text).toContain('[Page 1: text, then an image of the page]\nAbstract');
    expect(content[2].image_url).toBe('data:image/jpeg;base64,AAAA');
    expect(content[3].text).toContain('[Page 2: text only]\nAppendix');
    expect(content.at(-1).text).toBe('Analyze this paper.');
    expect(JSON.stringify(body)).not.toContain('JVBERi0=');
  });
});

describe('parseXaiResponse', () => {
  it('reads the answer past the reasoning item', () => {
    const out = parseXaiResponse(
      {
        status: 'completed',
        output: [{ type: 'reasoning', summary: [] }, message(outputText('{"ok":true}'))],
        usage: {
          input_tokens: 100,
          input_tokens_details: { cached_tokens: 64 },
          output_tokens: 40,
          total_tokens: 140,
        },
      },
      { expectStructured: true }
    );
    expect(out).toEqual({
      text: '{"ok":true}',
      structured: { ok: true },
      tokensIn: 100,
      tokensOut: 40,
      cacheReadTok: 64,
    });
  });

  it('counts reasoning tokens as output when xAI reports them outside output_tokens', () => {
    const out = parseXaiResponse({
      output: [message(outputText('303'))],
      usage: { input_tokens: 32, output_tokens: 9, total_tokens: 151 },
    });
    expect(out.tokensOut).toBe(119);
  });

  it.each([
    [{ output: [message({ type: 'refusal', refusal: 'No.' })] }],
    [{ status: 'incomplete', output: [], incomplete_details: { reason: 'content_filter' } }],
  ])('throws RefusalError: %j', (response) => {
    expect(() => parseXaiResponse(response, { expectStructured: true })).toThrow(RefusalError);
  });

  it('treats a refusal inside a failed response as a refusal', () => {
    const response = { status: 'failed', error: { message: 'Content violates usage guidelines.' } };
    expect(() => parseXaiResponse(response)).toThrow(RefusalError);
    expect(() => parseXaiResponse({ status: 'failed', error: { message: 'overloaded' } })).toThrow(
      'xai: overloaded'
    );
    expect(() => parseXaiResponse({ status: 'failed', error: 'overloaded' })).toThrow(
      'xai: overloaded'
    );
  });

  it('names a cut-off answer instead of failing on its JSON', () => {
    const response = {
      status: 'incomplete',
      incomplete_details: { reason: 'max_output_tokens' },
      output: [message(outputText('{"ok":'))],
    };
    expect(() => parseXaiResponse(response, { expectStructured: true })).toThrow(
      /cut off \(max_output_tokens\)/
    );
  });
});

describe('readXaiRefusal', () => {
  it.each([
    'Content violates usage guidelines.',
    'Content violates usage guidelines. Team: t-1, API key ID: k-1, Model: grok-4.7, Failed check: SAFETY_CHECK_TYPE_BIO',
    "I'm sorry, I can't help with that request.",
    'I’m sorry, but I can’t help with that.',
  ])('reads a refusal: %s', (error) => {
    const body = JSON.stringify({ code: 'permission-denied', error }).replace(/’/g, '\\u2019');
    const refusal = readXaiRefusal(body, 'grok-4.7');
    expect(refusal).toBeInstanceOf(RefusalError);
    expect(refusal).toMatchObject({ category: 'prohibited', explanation: error });
  });

  it.each(['Your team is blocked.', 'API key disabled for violating our usage guidelines.'])(
    'leaves an access error alone: %s',
    (error) => {
      expect(readXaiRefusal(JSON.stringify({ error }), 'grok-4.7')).toBeNull();
    }
  );
});
