import { loadFixture } from './fixtures.js';
import { getProviderConfig } from './providers.js';
import { ProviderError } from './ProviderError.js';
import { parseProviderRetryAfter } from './retryAfter.js';

/**
 * Call an LLM provider.
 *
 * @param {Object} input
 * @param {'anthropic'|'openai'|'google'|'own-service'} input.provider
 * @param {string} input.model
 * @param {string} input.prompt           Plain-text prompt (used for fixture hashing and live fallback)
 * @param {Object} [input.structuredOutput] Optional structured-output schema
 * @param {string} [input.apiKey]          API key (ignored in fixture mode)
 * @param {boolean} [input.cacheable]      When true + provider='anthropic', enables prompt
 *                                         caching via cache_control marker on cachePrefix.
 * @param {string}  [input.cachePrefix]    Static prefix content to cache. Required (non-empty)
 *                                         when cacheable is true. Ignored for non-Anthropic.
 * @param {string}  [input.pdfBase64]      Optional base64-encoded PDF bytes. Passed to adapters
 *                                         for providers that support native PDF content blocks
 *                                         (Anthropic, Google, OpenAI Responses). When present
 *                                         the OpenAI branch uses /v1/responses instead of
 *                                         /v1/chat/completions.
 * @param {{turns: Array<{speaker: string, text: string, style?: string}>,
 *          voices: Object<string, string>}} [input.speech]
 *                                         Two-host dialogue to voice (Google, or one turn at a
 *                                         time on 'own-service', which needs `baseUrl`). Replaces
 *                                         `prompt`; the result then carries `audio`, a list of
 *                                         {data, mimeType} parts with base64 data.
 *
 * @param {Object} options
 * @param {'live'|'fixture'} options.mode
 * @param {string} [options.fixturesDir]   Required when mode='fixture'
 *
 * @returns {Promise<{text: string, tokensIn: number, tokensOut: number, structured?: any, audio?: Array}>}
 */
export async function callModel(input, options = { mode: 'live' }) {
  // Validate provider up front and capture config for downstream use
  const providerCfg = getProviderConfig(input.provider);

  // Apply test overrides before hashing so fixture lookups are stable.
  // APARTURE_TEST_PDF_OVERRIDE replaces pdfBase64 with a constant placeholder,
  // ensuring the fixture hash doesn't depend on actual PDF byte content.
  const effectiveInput = { ...input };
  if (process.env.APARTURE_TEST_PDF_OVERRIDE && effectiveInput.pdfBase64 !== undefined) {
    effectiveInput.pdfBase64 = process.env.APARTURE_TEST_PDF_OVERRIDE;
  }

  if (options.mode === 'fixture') {
    if (!options.fixturesDir) {
      throw new Error('fixturesDir required in fixture mode');
    }
    const cached = await loadFixture(effectiveInput, options.fixturesDir);
    if (cached === null) {
      throw new Error(
        `no fixture found for input (provider=${input.provider}, model=${input.model})`
      );
    }
    return cached;
  }

  // Live mode — log the call so synthesis/check-briefing/suggest-profile
  // show progress in the dev terminal, matching the pattern legacy routes use.
  const providerLabel = input.provider.charAt(0).toUpperCase() + input.provider.slice(1);
  const logPayload = {
    model: input.model,
    promptLength: input.prompt?.length ?? 0,
    structured: !!input.structuredOutput,
  };
  if (input.cacheable) logPayload.cacheable = true;
  if (input.pdfBase64) logPayload.hasPdf = true;
  if (input.speech) logPayload.speechTurns = input.speech.turns.length;
  console.log(`Sending request to ${providerLabel}:`, logPayload);

  // Helper: log raw provider error server-side, throw a typed ProviderError
  // with HTTP status + parsed Retry-After preserved end-to-end. The route
  // catch propagates `status`/`retryAfterMs` to the client, which classifies
  // 429/503 as RateLimitError so makeRobustAPICall can honor Retry-After
  // and signal the per-provider rate-limit barrier.
  function throwProviderError(provider, response, rawText) {
    console.error(`[${provider}] API error ${response.status}:`, rawText);
    throw new ProviderError({
      provider,
      status: response.status,
      providerErrorBody: rawText,
      retryAfterMs: parseProviderRetryAfter(provider, response, rawText),
    });
  }

  if (effectiveInput.speech && !['google', 'own-service'].includes(effectiveInput.provider)) {
    throw new Error(`speech is not supported for provider: ${effectiveInput.provider}`);
  }

  if (effectiveInput.provider === 'anthropic') {
    const { buildAnthropicRequest, parseAnthropicResponse } =
      await import('./structured/anthropic.js');
    const req = buildAnthropicRequest(effectiveInput);
    const authValue = providerCfg.apiKeyPrefix
      ? `${providerCfg.apiKeyPrefix}${effectiveInput.apiKey}`
      : effectiveInput.apiKey;
    const response = await fetch(req.url, {
      method: req.method,
      headers: {
        ...req.headers,
        [providerCfg.apiKeyHeader]: authValue,
      },
      body: JSON.stringify(req.body),
    });
    if (!response.ok) {
      throwProviderError('anthropic', response, await response.text());
    }
    const json = await response.json();
    const result = parseAnthropicResponse(json, {
      expectStructured: !!effectiveInput.structuredOutput,
    });
    if (result.cacheReadTok || result.cacheCreateTok) {
      console.log(
        `[anthropic cache] read=${result.cacheReadTok ?? 0} create=${result.cacheCreateTok ?? 0}`
      );
    }
    return result;
  }

  if (effectiveInput.provider === 'google') {
    const { buildGoogleRequest, parseGoogleResponse } = await import('./structured/google.js');
    const speech = effectiveInput.speech ? await import('./structured/googleSpeech.js') : null;
    const req = speech
      ? speech.buildGoogleSpeechRequest(effectiveInput)
      : buildGoogleRequest(effectiveInput);
    const response = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: JSON.stringify(req.body),
    });
    if (!response.ok) {
      throwProviderError('google', response, await response.text());
    }
    const json = await response.json();
    if (speech) return speech.parseGoogleSpeechResponse(json);
    return parseGoogleResponse(json, { expectStructured: !!effectiveInput.structuredOutput });
  }

  if (effectiveInput.provider === 'own-service') {
    const { buildOpenAISpeechRequest, parseOpenAISpeechResponse } =
      await import('./structured/openaiSpeech.js');
    const req = buildOpenAISpeechRequest(effectiveInput);
    let response;
    let data;
    try {
      response = await fetch(req.url, {
        method: req.method,
        headers: req.headers,
        body: JSON.stringify(req.body),
      });
      data = Buffer.from(await response.arrayBuffer());
    } catch (cause) {
      const why = cause.cause?.code ?? cause.message;
      throw new Error(`no answer from the speech service at ${req.url} (${why})`, { cause });
    }
    if (!response.ok) {
      throwProviderError('speech service', response, data.toString());
    }
    return parseOpenAISpeechResponse(data, response.headers.get('content-type') ?? '');
  }

  if (effectiveInput.provider === 'openai') {
    const {
      buildOpenAIRequest,
      buildOpenAIResponsesRequest,
      parseOpenAIResponse,
      parseOpenAIResponsesResponse,
    } = await import('./structured/openai.js');

    const req = effectiveInput.pdfBase64
      ? buildOpenAIResponsesRequest(effectiveInput)
      : buildOpenAIRequest(effectiveInput);

    const authValue = providerCfg.apiKeyPrefix
      ? `${providerCfg.apiKeyPrefix}${effectiveInput.apiKey}`
      : effectiveInput.apiKey;

    const response = await fetch(req.url, {
      method: req.method,
      headers: {
        ...req.headers,
        [providerCfg.apiKeyHeader]: authValue,
      },
      body: JSON.stringify(req.body),
    });
    if (!response.ok) {
      throwProviderError('openai', response, await response.text());
    }
    const json = await response.json();
    const result = effectiveInput.pdfBase64
      ? parseOpenAIResponsesResponse(json, {
          expectStructured: !!effectiveInput.structuredOutput,
        })
      : parseOpenAIResponse(json, { expectStructured: !!effectiveInput.structuredOutput });
    if (result.cacheReadTok) {
      console.log(`[openai cache] read=${result.cacheReadTok}`);
    }
    return result;
  }

  throw new Error(`live mode not yet implemented for provider: ${effectiveInput.provider}`);
}
