import { describe, it, expect } from 'vitest';
import {
  buildAnthropicRequest,
  parseAnthropicResponse,
} from '../../../../lib/llm/structured/anthropic.js';
import { MODEL_REGISTRY } from '../../../../utils/models.js';

describe('buildAnthropicRequest', () => {
  it('builds a plain text request with adaptive thinking', () => {
    const req = buildAnthropicRequest({
      model: 'claude-opus-5-5',
      prompt: 'Say hi.',
    });
    expect(req.body.model).toBe('claude-opus-5-5');
    expect(req.body.messages).toEqual([{ role: 'user', content: 'Say hi.' }]);
    expect(req.body.thinking).toEqual({ type: 'adaptive' });
    expect(req.body.tools).toBeUndefined();
  });

  it('sends structured output as output_config.format with no tools (thinking enabled)', () => {
    const req = buildAnthropicRequest({
      model: 'claude-opus-5-5',
      prompt: 'Summarize.',
      structuredOutput: {
        name: 'summary',
        description: 'A structured summary',
        schema: { type: 'object', properties: { headline: { type: 'string' } } },
      },
    });
    expect(req.body.thinking).toEqual({ type: 'adaptive' });
    expect(req.body.output_config).toEqual({
      format: {
        type: 'json_schema',
        schema: { type: 'object', properties: { headline: { type: 'string' } } },
      },
    });
    // Opus 5.5 / Sonnet 5.5 / Fable 5.1 400 on forced tool_choice; the
    // structured-output path needs no tool at all.
    expect(req.body.tools).toBeUndefined();
    expect(req.body.tool_choice).toBeUndefined();
  });

  it('uses the same schema path on Haiku 4.5, without thinking', () => {
    const req = buildAnthropicRequest({
      model: 'claude-haiku-4-5',
      prompt: 'Summarize.',
      structuredOutput: {
        name: 'summary',
        schema: { type: 'object', properties: { headline: { type: 'string' } } },
      },
    });
    // No thinking block — Haiku 4.5 rejects adaptive thinking.
    expect(req.body.thinking).toBeUndefined();
    expect(req.body.output_config.format.type).toBe('json_schema');
    expect(req.body.tool_choice).toBeUndefined();
  });

  it('passes effort through only for models with adaptive thinking', () => {
    const opus = buildAnthropicRequest({ model: 'claude-opus-5-5', prompt: 'Hi.', effort: 'low' });
    expect(opus.body.output_config).toEqual({ effort: 'low' });
    const haiku45 = buildAnthropicRequest({
      model: 'claude-haiku-4-5',
      prompt: 'Hi.',
      effort: 'low',
    });
    expect(haiku45.body.output_config).toBeUndefined();
  });

  // Adaptive thinking is version-gated: only 4.6+ Opus/Sonnet (and the 5.x
  // line) get `thinking: {type: 'adaptive'}`. Pre-4.6 Opus/Sonnet require
  // the older `{type: 'enabled', budget_tokens}` shape and 400 on adaptive.
  it.each([
    ['claude-opus-5-5', true],
    ['claude-sonnet-5-5', true],
    ['claude-haiku-5-5', true],
    ['claude-fable-5-1', true],
    ['claude-opus-4-8', true], // unregistered now; regex fallback
    ['claude-opus-4-6', true],
    ['claude-sonnet-4-6', true],
    ['claude-opus-4.7', true], // dotted user-facing form
    ['claude-opus-4-5', false], // pre-4.6 legacy — adaptive would 400
    ['claude-opus-4-1', false],
    ['claude-sonnet-4-5', false],
    ['claude-sonnet-4-5-20250929', false], // date-stamped legacy apiId
    ['claude-haiku-4-5', false], // Haiku 4.5 rejects adaptive thinking
    ['claude-haiku-6-0', true], // unregistered future Haiku: regex fallback
    ['claude-mythos-5-1', true], // unregistered Mythos: thinking always on
    ['claude-3-5-sonnet-20241022', false], // old date-first naming
  ])('adaptive thinking gate: %s → %s', (model, expected) => {
    const req = buildAnthropicRequest({ model, prompt: 'Hi.' });
    if (expected) {
      expect(req.body.thinking).toEqual({ type: 'adaptive' });
    } else {
      expect(req.body.thinking).toBeUndefined();
    }
  });

  // The thinking gate is registry-driven: MODEL_REGISTRY's
  // supportsAdaptiveThinking flag (utils/models.js) wins over the
  // version-parsing fallback, which applies only to unregistered apiIds.
  it('honors the registry flag over the version regex for a registered apiId', () => {
    // Hypothetical: an apiId the regex would gate ON (sonnet, major 9) whose
    // registry entry says adaptive thinking is unsupported. The registry
    // must win — this is what lets a future capability change ship as a
    // one-line registry edit.
    const key = '__test-sonnet-9';
    MODEL_REGISTRY[key] = {
      apiId: 'claude-sonnet-9-0',
      provider: 'Anthropic',
      supportsAdaptiveThinking: false,
      inputPerMTok: null,
      outputPerMTok: null,
    };
    try {
      const req = buildAnthropicRequest({ model: 'claude-sonnet-9-0', prompt: 'Hi.' });
      expect(req.body.thinking).toBeUndefined();
    } finally {
      delete MODEL_REGISTRY[key];
    }
    // Same apiId without the registry entry falls back to the regex → on.
    const fallback = buildAnthropicRequest({ model: 'claude-sonnet-9-0', prompt: 'Hi.' });
    expect(fallback.body.thinking).toEqual({ type: 'adaptive' });
  });

  it('falls back to the version regex for unregistered apiIds', () => {
    // Neither id is in MODEL_REGISTRY: the 4.6 sonnet date-stamp passes the
    // version gate, the pre-4.6 one fails it.
    expect(MODEL_REGISTRY['claude-sonnet-4-6-20990101']).toBeUndefined();
    expect(MODEL_REGISTRY['claude-sonnet-4-5-20250929']).toBeUndefined();
    const modern = buildAnthropicRequest({ model: 'claude-sonnet-4-6-20990101', prompt: 'Hi.' });
    expect(modern.body.thinking).toEqual({ type: 'adaptive' });
    const legacy = buildAnthropicRequest({ model: 'claude-sonnet-4-5-20250929', prompt: 'Hi.' });
    expect(legacy.body.thinking).toBeUndefined();
  });

  it('keeps Fable 5.1 on adaptive thinking via its registry entry', () => {
    const req = buildAnthropicRequest({
      model: 'claude-fable-5-1',
      prompt: 'Summarize.',
      structuredOutput: {
        name: 'summary',
        schema: { type: 'object', properties: { headline: { type: 'string' } } },
      },
    });
    expect(req.body.thinking).toEqual({ type: 'adaptive' });
    expect(req.body.tool_choice).toBeUndefined();
  });

  it('sends adaptive thinking for Opus 5', () => {
    const req = buildAnthropicRequest({ model: 'claude-opus-5', prompt: 'Hi.' });
    expect(req.body.thinking).toEqual({ type: 'adaptive' });
  });

  it('defaults max_tokens to 64000, enough for thinking and a briefing over 100 papers', () => {
    const req = buildAnthropicRequest({
      model: 'claude-opus-5-5',
      prompt: 'Hi.',
    });
    expect(req.body.max_tokens).toBe(64000);
  });

  it('respects a custom maxTokens override', () => {
    const req = buildAnthropicRequest({
      model: 'claude-opus-5-5',
      prompt: 'Hi.',
      maxTokens: 1024,
    });
    expect(req.body.max_tokens).toBe(1024);
  });

  it('produces a plain-string content field when cacheable is omitted (backward compat)', () => {
    const req = buildAnthropicRequest({
      model: 'claude-opus-5-5',
      prompt: 'Hello world',
    });
    expect(req.body.messages).toEqual([{ role: 'user', content: 'Hello world' }]);
  });

  it('produces a two-block content array with cache_control on the prefix block when cacheable is true', () => {
    const req = buildAnthropicRequest({
      model: 'claude-opus-5-5',
      prompt: 'Variable tail',
      cacheable: true,
      cachePrefix: 'Static prefix text',
    });
    expect(req.body.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Static prefix text', cache_control: { type: 'ephemeral' } },
          { type: 'text', text: 'Variable tail' },
        ],
      },
    ]);
  });

  it('produces a two-block content array with document block when pdfBase64 is provided', () => {
    const req = buildAnthropicRequest({
      model: 'claude-opus-5-5',
      prompt: 'Analyze this paper.',
      pdfBase64: 'AAAA',
    });
    expect(req.body.messages[0].content).toEqual([
      {
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data: 'AAAA' },
      },
      { type: 'text', text: 'Analyze this paper.' },
    ]);
  });

  it('produces a three-block content array with cache_control then document then text when cacheable + pdfBase64', () => {
    const req = buildAnthropicRequest({
      model: 'claude-opus-5-5',
      prompt: 'Analyze this paper.',
      pdfBase64: 'AAAA',
      cacheable: true,
      cachePrefix: 'Static scoring rubric.',
    });
    expect(req.body.messages[0].content).toEqual([
      {
        type: 'text',
        text: 'Static scoring rubric.',
        cache_control: { type: 'ephemeral' },
      },
      {
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data: 'AAAA' },
      },
      { type: 'text', text: 'Analyze this paper.' },
    ]);
  });
});

describe('parseAnthropicResponse', () => {
  it('extracts text content', () => {
    const response = {
      content: [{ type: 'text', text: 'Hello there.' }],
      usage: { input_tokens: 10, output_tokens: 3 },
    };
    const result = parseAnthropicResponse(response);
    expect(result.text).toBe('Hello there.');
    expect(result.tokensIn).toBe(10);
    expect(result.tokensOut).toBe(3);
    expect(result.structured).toBeUndefined();
  });

  it('parses the output_config text block into structured when asked', () => {
    const response = {
      content: [
        { type: 'thinking', thinking: '', signature: 'sig' },
        { type: 'text', text: '{"headline":"Big news"}' },
      ],
      stop_reason: 'end_turn',
      usage: { input_tokens: 20, output_tokens: 8 },
    };
    const result = parseAnthropicResponse(response, { expectStructured: true });
    expect(result.structured).toEqual({ headline: 'Big news' });
    expect(result.text).toBe('{"headline":"Big news"}');
  });

  it('names truncation at max_tokens instead of failing on half a JSON object', () => {
    const response = {
      content: [{ type: 'text', text: '{"headline":"Big ne' }],
      stop_reason: 'max_tokens',
      usage: { input_tokens: 20, output_tokens: 16000 },
    };
    expect(() => parseAnthropicResponse(response, { expectStructured: true })).toThrow(
      /cut off at max_tokens/
    );
  });

  it('discards a reply that ended with schema_enforcement_failed, even if it parses', () => {
    const response = {
      content: [{ type: 'text', text: '{"headline":"Big news"}' }],
      stop_reason: 'schema_enforcement_failed',
      usage: { input_tokens: 20, output_tokens: 8 },
    };
    expect(() => parseAnthropicResponse(response, { expectStructured: true })).toThrow(
      expect.objectContaining({ status: 502, code: 'UNUSABLE_REPLY' })
    );
  });

  it('names a context window that ran out', () => {
    const response = {
      stop_reason: 'model_context_window_exceeded',
      content: [{ type: 'text', text: '{"a":' }],
    };
    expect(() => parseAnthropicResponse(response, { expectStructured: true })).toThrow(
      /cut off at the end of the context window/
    );
  });

  it('reports a malformed structured reply with the parse error', () => {
    const response = {
      content: [{ type: 'text', text: 'Here is your summary.' }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 20, output_tokens: 8 },
    };
    expect(() => parseAnthropicResponse(response, { expectStructured: true })).toThrow(
      /failed to parse Anthropic structured response/
    );
  });

  it('still reads a tool_use payload (responses from the earlier strict-tool path)', () => {
    const response = {
      content: [{ type: 'tool_use', name: 'summary', input: { headline: 'Big news' } }],
      usage: { input_tokens: 20, output_tokens: 8 },
    };
    const result = parseAnthropicResponse(response);
    expect(result.structured).toEqual({ headline: 'Big news' });
    expect(result.tokensIn).toBe(20);
  });

  it('concatenates multiple text parts in order', () => {
    const response = {
      content: [
        { type: 'text', text: 'Hello ' },
        { type: 'text', text: 'world.' },
      ],
      usage: { input_tokens: 5, output_tokens: 2 },
    };
    const result = parseAnthropicResponse(response);
    expect(result.text).toBe('Hello world.');
  });

  it('skips thinking blocks from adaptive thinking', () => {
    const response = {
      content: [
        {
          type: 'thinking',
          thinking: 'Let me reason about this...',
          signature: 'WaUjzkypQ2mUEVM36O2...',
        },
        { type: 'text', text: 'The answer is 42.' },
      ],
      usage: { input_tokens: 15, output_tokens: 10 },
    };
    const result = parseAnthropicResponse(response);
    expect(result.text).toBe('The answer is 42.');
    expect(result.structured).toBeUndefined();
    expect(result.tokensIn).toBe(15);
  });

  it('handles thinking block followed by tool_use', () => {
    const response = {
      content: [
        {
          type: 'thinking',
          thinking: 'I should use the tool...',
          signature: 'abc123...',
        },
        { type: 'tool_use', name: 'summary', input: { headline: 'Big news' } },
      ],
      usage: { input_tokens: 25, output_tokens: 12 },
    };
    const result = parseAnthropicResponse(response);
    expect(result.structured).toEqual({ headline: 'Big news' });
    expect(result.text).toBe('');
  });

  it('returns safe defaults for an empty response', () => {
    const result = parseAnthropicResponse({});
    expect(result.text).toBe('');
    expect(result.tokensIn).toBe(0);
    expect(result.tokensOut).toBe(0);
    expect(result.structured).toBeUndefined();
  });

  it('surfaces cache_read_input_tokens and cache_creation_input_tokens when present', () => {
    const out = parseAnthropicResponse({
      content: [{ type: 'text', text: 'ok' }],
      usage: {
        input_tokens: 10,
        output_tokens: 5,
        cache_read_input_tokens: 900,
        cache_creation_input_tokens: 100,
      },
    });
    expect(out.tokensIn).toBe(10);
    expect(out.tokensOut).toBe(5);
    expect(out.cacheReadTok).toBe(900);
    expect(out.cacheCreateTok).toBe(100);
  });

  it('omits cache token fields when provider does not report them', () => {
    const out = parseAnthropicResponse({
      content: [{ type: 'text', text: 'ok' }],
      usage: { input_tokens: 10, output_tokens: 5 },
    });
    expect(out.cacheReadTok).toBeUndefined();
    expect(out.cacheCreateTok).toBeUndefined();
  });
});
