// Single LLM dispatcher for text, structured-output, and speech requests across
// all supported providers, with test-only fixture replay.

import { loadFixture } from './fixtures.js';
import { getProviderConfig } from './providers.js';
import {
  FAILURE_CODES,
  ProviderError,
  classifyProviderFailure,
  unusableReply,
} from './ProviderError.js';
import { providerPost } from './providerPost.js';
import { parseProviderRetryAfter } from './retryAfter.js';
import {
  buildAnthropicRequest,
  parseAnthropicResponse,
  readAnthropicUsage,
} from './structured/anthropic.js';
import {
  buildOpenRouterRequest,
  buildOwnServerRequest,
  parseOpenRouterResponse,
  parseOwnServerResponse,
  readOpenRouterRefusal,
  readOpenRouterUsage,
} from './structured/chatCompletions.js';
import { buildElevenLabsSpeechRequest } from './structured/elevenLabsSpeech.js';
import { buildGoogleRequest, parseGoogleResponse, readGoogleUsage } from './structured/google.js';
import { buildGoogleSpeechRequest, parseGoogleSpeechResponse } from './structured/googleSpeech.js';
import {
  buildOpenAISpeechRequest,
  parseRawSpeech,
  readRawSpeech,
} from './structured/openaiSpeech.js';
import { buildOpenAIRequest, parseOpenAIResponse, readOpenAIUsage } from './structured/openai.js';
import {
  buildXaiRequest,
  parseXaiResponse,
  readXaiRefusal,
  readXaiUsage,
} from './structured/xai.js';

// Longest wait for one reply. A full output budget takes a slow model over
// 15 minutes, and a call that is given up on has usually been billed.
const CALL_TIMEOUT_MS = 20 * 60_000;

const ADAPTERS = {
  anthropic: {
    build: buildAnthropicRequest,
    parse: parseAnthropicResponse,
    readUsage: readAnthropicUsage,
  },
  google: { build: buildGoogleRequest, parse: parseGoogleResponse, readUsage: readGoogleUsage },
  openai: { build: buildOpenAIRequest, parse: parseOpenAIResponse, readUsage: readOpenAIUsage },
  xai: {
    build: buildXaiRequest,
    parse: parseXaiResponse,
    readUsage: readXaiUsage,
    readRefusal: readXaiRefusal,
  },
  openrouter: {
    build: buildOpenRouterRequest,
    parse: parseOpenRouterResponse,
    readUsage: readOpenRouterUsage,
    readRefusal: readOpenRouterRefusal,
  },
  'own-server': {
    build: buildOwnServerRequest,
    parse: parseOwnServerResponse,
    readUsage: readOpenAIUsage,
  },
};

const SPEECH_ADAPTERS = {
  google: {
    build: buildGoogleSpeechRequest,
    parse: parseGoogleSpeechResponse,
    readUsage: readGoogleUsage,
  },
  'speech-service': {
    build: buildOpenAISpeechRequest,
    read: readRawSpeech,
    parse: parseRawSpeech,
  },
  elevenlabs: {
    build: buildElevenLabsSpeechRequest,
    read: readRawSpeech,
    parse: parseRawSpeech,
  },
};

function adapterFor({ provider, speech }) {
  const adapter = (speech ? SPEECH_ADAPTERS : ADAPTERS)[provider];
  if (!adapter) {
    throw new Error(`${speech ? 'speech' : 'text'} is not supported for provider: ${provider}`);
  }
  return adapter;
}

async function readJson(response, provider) {
  try {
    return await response.json();
  } catch (err) {
    throw unusableReply(provider, `${provider}: the reply was not JSON (${err.message})`);
  }
}

// The address leads to no server, which the next call would find too.
const NO_SERVER = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH']);

// The providers whose address is in .env.local, and what to tell the user.
const OWN_ADDRESS = {
  'own-server': 'Start your model server, or correct APARTURE_LLM_URL',
  'speech-service': 'Start your speech service, or correct APARTURE_SPEECH_URL',
};

// Send the request, giving up after `timeoutMs` with an error that says so, or
// when the caller's signal fires.
async function postWithin(timeoutMs, callerSignal, provider, { url, headers, body }) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = callerSignal ? AbortSignal.any([timeout, callerSignal]) : timeout;
  try {
    return await providerPost(url, { headers, body: JSON.stringify(body), signal });
  } catch (err) {
    callerSignal?.throwIfAborted();
    if (timeout.aborted) {
      throw new ProviderError({
        provider,
        status: 504,
        code: FAILURE_CODES.MODEL_TIMEOUT,
        message: `${provider}: no reply within ${Math.round(timeoutMs / 60_000)} minutes`,
      });
    }
    if (OWN_ADDRESS[provider] && NO_SERVER.has(err.code)) {
      throw new ProviderError({
        provider,
        status: 502,
        code: FAILURE_CODES.ACCOUNT_REJECTED,
        message: `${provider}: nothing answers at ${new URL(url).origin}. ${OWN_ADDRESS[provider]} in .env.local`,
      });
    }
    throw new Error(`${provider}: connection failed (${err.code ?? err.message})`, { cause: err });
  }
}

/**
 * Call an LLM provider.
 *
 * @param {Object} input
 * @param {'anthropic'|'openai'|'google'|'xai'|'openrouter'|'own-server'|'elevenlabs'|
 *   'speech-service'} input.provider
 * @param {string} input.model
 * @param {string} input.prompt           Plain-text prompt (used for fixture hashing and live fallback)
 * @param {Object} [input.structuredOutput] Optional structured-output schema
 * @param {string} [input.apiKey]          API key (ignored in fixture mode)
 * @param {boolean} [input.cacheable]      When true + provider='anthropic', enables prompt
 *                                         caching via cache_control marker on cachePrefix.
 * @param {string}  [input.cachePrefix]    Static prefix content to cache. Required (non-empty)
 *                                         when cacheable is true. Ignored for non-Anthropic.
 * @param {{turns: Array<{speaker: string, text: string, style?: string}>,
 *          voices: Object<string, string>}} [input.speech]
 *                                         Two-host dialogue to voice (Google or ElevenLabs, or
 *                                         one turn at a time on 'speech-service', which needs
 *                                         `baseUrl`). Replaces `prompt`; the result then carries
 *                                         `audio`, a list of {data, mimeType} parts with base64
 *                                         data.
 *
 * @param {Object} options
 * @param {'live'|'fixture'} options.mode
 * @param {string} [options.fixturesDir]   Required when mode='fixture'
 * @param {number} [options.timeoutMs]     Longest wait for a live reply
 * @param {AbortSignal} [options.signal]   Closes the provider connection when it fires
 *
 * @returns {Promise<{text: string, tokensIn: number, tokensOut: number, structured?: any,
 *   audio?: Array}>}
 *   An error for a reply that was billed but cannot be used holds its tokens in `usage`.
 */
export async function callModel(input, options = { mode: 'live' }) {
  // Validate provider up front and capture config for downstream use
  const providerCfg = getProviderConfig(input.provider);

  if (options.mode === 'fixture') {
    if (!options.fixturesDir) {
      throw new Error('fixturesDir required in fixture mode');
    }
    const cached = await loadFixture(input, options.fixturesDir);
    if (cached === null) {
      throw new Error(
        `no fixture found for input (provider=${input.provider}, model=${input.model})`
      );
    }
    return cached;
  }

  // Log the call, so that the terminal shows progress.
  const providerLabel = input.provider.charAt(0).toUpperCase() + input.provider.slice(1);
  const logPayload = {
    model: input.model,
    promptLength: input.prompt?.length ?? 0,
    structured: !!input.structuredOutput,
  };
  if (input.cacheable) logPayload.cacheable = true;
  if (input.speech) logPayload.speechTurns = input.speech.turns.length;
  console.log(`Sending request to ${providerLabel}:`, logPayload);

  const { build, parse, read = readJson, readUsage, readRefusal } = adapterFor(input);
  const request = build(input);
  // A key pasted with a line break is not a valid header value. The user's own
  // server or speech service may need none.
  const apiKey = input.apiKey?.trim();
  if (apiKey) {
    request.headers[providerCfg.apiKeyHeader] = `${providerCfg.apiKeyPrefix ?? ''}${apiKey}`;
  }
  const response = await postWithin(
    options.timeoutMs ?? CALL_TIMEOUT_MS,
    options.signal,
    input.provider,
    request
  );
  if (!response.ok) {
    // Log the raw provider error server-side and throw a typed error. The
    // route's catch passes status, code and retryAfterMs to the client.
    const rawText = await response.text();
    console.error(`[${input.provider}] API error ${response.status}:`, rawText);
    const refusal = readRefusal?.(rawText, input.model);
    if (refusal) throw refusal;
    const retryAfterMs = parseProviderRetryAfter(input.provider, response, rawText);
    // OpenRouter also answers 402 while calls in progress hold the remaining
    // credit. Only then does it say when to try again.
    const status = response.status === 402 && retryAfterMs !== null ? 429 : response.status;
    throw new ProviderError({
      provider: input.provider,
      status,
      code: classifyProviderFailure({ status, rawText, retryAfterMs }),
      providerErrorBody: rawText,
      retryAfterMs,
    });
  }

  const reply = await read(response, input.provider);
  let result;
  try {
    result = parse(reply, { expectStructured: !!input.structuredOutput, request });
    if (!result.text?.trim() && result.structured === undefined && !result.audio) {
      throw unusableReply(input.provider, `${input.provider}: the reply was empty`);
    }
  } catch (err) {
    err.usage = reply && typeof reply === 'object' ? readUsage?.(reply) : undefined;
    throw err;
  }
  if (result.cacheReadTok || result.cacheCreateTok) {
    console.log(
      `[${input.provider} cache] read=${result.cacheReadTok ?? 0} create=${result.cacheCreateTok ?? 0}`
    );
  }
  return result;
}
