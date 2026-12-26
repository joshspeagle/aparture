import { describe, it, expect } from 'vitest';
import { buildGoogleRequest, parseGoogleResponse } from '../../../../lib/llm/structured/google.js';

describe('buildGoogleRequest', () => {
  it('builds a plain text request with a contents array', () => {
    const req = buildGoogleRequest({
      model: 'gemini-3.8-flash',
      prompt: 'Say hi.',
      apiKey: 'test-key',
    });
    expect(req.url).toContain('gemini-3.8-flash');
    // The key rides in a header, never in the URL (URLs end up in logs).
    expect(req.url).not.toContain('test-key');
    expect(req.headers['x-goog-api-key']).toBe('test-key');
    expect(req.body.contents[0].parts[0].text).toBe('Say hi.');
    expect(req.body.generationConfig?.responseSchema).toBeUndefined();
  });

  it('adds responseSchema + responseMimeType when structuredOutput is provided', () => {
    const req = buildGoogleRequest({
      model: 'gemini-3.8-flash',
      prompt: 'Summarize.',
      apiKey: 'test-key',
      structuredOutput: {
        name: 'summary',
        schema: { type: 'object', properties: { headline: { type: 'string' } } },
      },
    });
    expect(req.body.generationConfig.responseMimeType).toBe('application/json');
    expect(req.body.generationConfig.responseSchema).toEqual({
      type: 'object',
      properties: { headline: { type: 'string' } },
    });
  });

  it('strips additionalProperties and $schema/$id/$ref from responseSchema (v1beta does not support them)', () => {
    const req = buildGoogleRequest({
      model: 'gemini-3-flash',
      prompt: 'p',
      apiKey: 'KEY',
      structuredOutput: {
        name: 'filter_response',
        schema: {
          $schema: 'https://json-schema.org/draft/2020-12/schema',
          $id: 'https://example.com/filter',
          type: 'object',
          additionalProperties: false,
          required: ['verdicts'],
          properties: {
            verdicts: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['paperIndex'],
                properties: { paperIndex: { type: 'integer' } },
              },
            },
          },
        },
      },
    });
    const schema = req.body.generationConfig.responseSchema;
    // additionalProperties is stripped (v1beta responseSchema still rejects it)
    expect(schema.additionalProperties).toBeUndefined();
    expect(schema.properties.verdicts.items.additionalProperties).toBeUndefined();
    // $schema and $id are stripped
    expect(schema.$schema).toBeUndefined();
    expect(schema.$id).toBeUndefined();
    // Structural fields preserved
    expect(schema.required).toEqual(['verdicts']);
    expect(schema.properties.verdicts.items.required).toEqual(['paperIndex']);
    expect(schema.properties.verdicts.items.properties.paperIndex.type).toBe('integer');
  });

  it('converts ["T","null"] type unions to nullable: true (OpenAPI-3.0 subset)', () => {
    const req = buildGoogleRequest({
      model: 'gemini-3-flash',
      prompt: 'p',
      apiKey: 'KEY',
      structuredOutput: {
        name: 'suggest_profile',
        schema: {
          type: 'object',
          properties: {
            noChangeReason: { type: ['string', 'null'] },
            value: { type: ['number', 'null'] },
            plain: { type: 'string' },
          },
          required: ['noChangeReason', 'value', 'plain'],
        },
      },
    });
    const schema = req.body.generationConfig.responseSchema;
    expect(schema.properties.noChangeReason).toEqual({ type: 'string', nullable: true });
    expect(schema.properties.value).toEqual({ type: 'number', nullable: true });
    // Non-union type left alone
    expect(schema.properties.plain).toEqual({ type: 'string' });
  });

  it('produces a single text part when no pdfBase64', () => {
    const req = buildGoogleRequest({
      model: 'gemini-3.8-flash',
      prompt: 'Hello.',
      apiKey: 'KEY',
    });
    expect(req.body.contents[0].parts).toEqual([{ text: 'Hello.' }]);
  });

  it('appends an inlineData part after the text part when pdfBase64 is provided', () => {
    const req = buildGoogleRequest({
      model: 'gemini-3.8-flash',
      prompt: 'Analyze this.',
      apiKey: 'KEY',
      pdfBase64: 'BBBB',
    });
    expect(req.body.contents[0].parts).toEqual([
      { text: 'Analyze this.' },
      { inlineData: { mimeType: 'application/pdf', data: 'BBBB' } },
    ]);
    expect(req.body.cacheControl).toBeUndefined();
  });

  it('on Gemini 4 models turns off paid cache writes and asks for the PDF text layer', () => {
    for (const model of [
      'gemini-helium',
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-4-hydrogen',
    ]) {
      const req = buildGoogleRequest({ model, prompt: 'P', apiKey: 'KEY', pdfBase64: 'BBBB' });
      expect(req.body.cacheControl, model).toEqual({ mode: 'OFF' });
      expect(req.body.contents[0].parts[1], model).toEqual({
        inlineData: { mimeType: 'application/pdf', data: 'BBBB' },
        documentMetadata: { contentLayers: ['PAGE_IMAGE', 'PAGE_TEXT'] },
      });
    }
  });
});

describe('buildGoogleRequest thinking level', () => {
  const thinkingFor = (input) =>
    buildGoogleRequest({ prompt: 'P', apiKey: 'KEY', ...input }).body.generationConfig
      .thinkingConfig;

  it("asks for each model's lowest level when the call needs little reasoning", () => {
    expect(thinkingFor({ model: 'gemini-helium', lightThinking: true })).toEqual({
      thinkingLevel: 'minimal',
    });
    // The other Gemini 4 models reject 'minimal'.
    for (const model of ['gemini-4-neon', 'gemini-4-carbon', 'gemini-4-hydrogen']) {
      expect(thinkingFor({ model, lightThinking: true }), model).toEqual({ thinkingLevel: 'low' });
    }
  });

  it('otherwise leaves the level to the model, and sends none to an unregistered one', () => {
    expect(thinkingFor({ model: 'gemini-helium' })).toBeUndefined();
    expect(thinkingFor({ model: 'gemini-99', lightThinking: true })).toBeUndefined();
  });
});

describe('parseGoogleResponse', () => {
  it('extracts text content', () => {
    const response = {
      candidates: [{ content: { parts: [{ text: 'Hello.' }] } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2 },
    };
    const result = parseGoogleResponse(response);
    expect(result.text).toBe('Hello.');
    expect(result.tokensIn).toBe(10);
    expect(result.tokensOut).toBe(2);
  });

  it('parses structured JSON when responseSchema was requested', () => {
    const response = {
      candidates: [{ content: { parts: [{ text: '{"headline":"Big news"}' }] } }],
      usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 5 },
    };
    const result = parseGoogleResponse(response, { expectStructured: true });
    expect(result.structured).toEqual({ headline: 'Big news' });
  });

  it('returns empty text and zero tokens when response is malformed', () => {
    const out = parseGoogleResponse({});
    expect(out.text).toBe('');
    expect(out.tokensIn).toBe(0);
    expect(out.tokensOut).toBe(0);
  });
});

describe('parseGoogleResponse token accounting and truncation', () => {
  it('counts thinking tokens as output (Google bills them at the output rate)', () => {
    const out = parseGoogleResponse({
      candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 300 },
    });
    expect(out.tokensIn).toBe(100);
    expect(out.tokensOut).toBe(320);
  });

  it.each(['MAX_TOKENS', 'CONTINUATION'])(
    'names a %s cut-off instead of failing on half a JSON object',
    (finishReason) => {
      const response = {
        candidates: [{ content: { parts: [{ text: '{"a":' }] }, finishReason }],
        usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 },
      };
      expect(() => parseGoogleResponse(response, { expectStructured: true })).toThrow(
        new RegExp(`cut off \\(finishReason: ${finishReason}\\)`)
      );
    }
  );
});
