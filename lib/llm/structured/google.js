import { PROVIDERS } from '../providers.js';
import { parseStructuredText, truncatedReply, unusableReply } from '../ProviderError.js';
import { RefusalError } from '../RefusalError.js';
import { registryEntryByApiId } from '../../../utils/models.js';

// The output budget ran out. Gemini 4 says CONTINUATION over non-streaming
// generateContent.
export const CUT_OFF_FINISH_REASONS = new Set(['MAX_TOKENS', 'CONTINUATION']);

// Google finishReason values that mean "the model declined on content
// grounds", as distinct from ones that mean "generation stopped for a
// mechanical reason". MAX_TOKENS is deliberately absent: a truncated
// response is a budget problem that a retry or a larger maxTokens can fix,
// so it must stay on the generic-error path rather than being reported to
// the user as a safety refusal.
const GOOGLE_REFUSAL_FINISH_REASONS = new Set([
  'SAFETY',
  'PROHIBITED_CONTENT',
  'BLOCKLIST',
  'SPII',
  'IMAGE_SAFETY',
  'RECITATION',
]);

// Google's responseSchema endpoint uses an OpenAPI 3.0 subset that rejects
// several JSON Schema fields. Nov 2025 added native `additionalProperties`
// support to the newer `response_json_schema` field, NOT the `responseSchema`
// field used here — verified via live 400 error:
//   "Unknown name 'additionalProperties' at 'generation_config.response_schema'".
// So we still strip it. We also strip `$schema`/`$id`/`$ref`.
const GOOGLE_UNSUPPORTED_KEYS = new Set(['additionalProperties', '$schema', '$id', '$ref']);

// OpenAPI 3.0 represents optional/nullable fields as `nullable: true` rather
// than JSON Schema's `type: ["T", "null"]` union. When we see the union form
// (added for OpenAI strict compatibility), convert it: unwrap the primary
// type and set `nullable: true`.
function convertNullableTypeUnion(node) {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return node;
  if (!Array.isArray(node.type)) return node;
  const nonNull = node.type.filter((t) => t !== 'null');
  const hasNull = node.type.includes('null');
  if (nonNull.length !== 1) return node; // leave unchanged if we can't unambiguously pick
  return { ...node, type: nonNull[0], ...(hasNull ? { nullable: true } : {}) };
}

function sanitizeSchemaForGoogle(node) {
  if (Array.isArray(node)) return node.map(sanitizeSchemaForGoogle);
  if (node && typeof node === 'object') {
    const converted = convertNullableTypeUnion(node);
    const out = {};
    for (const [k, v] of Object.entries(converted)) {
      if (GOOGLE_UNSUPPORTED_KEYS.has(k)) continue;
      out[k] = sanitizeSchemaForGoogle(v);
    }
    return out;
  }
  return node;
}

/**
 * Build an HTTP request descriptor for the Google Gemini generateContent API.
 *
 * Google uses per-model URLs (`/v1beta/models/<model>:generateContent`). The
 * apiKey goes in the `x-goog-api-key` header of the returned descriptor, so
 * callModel sends it as-is without adding auth of its own.
 *
 * Gemini 4 models get two extra fields:
 * - `cacheControl: {mode: 'OFF'}`. From 2027-01-12 Google bills automatic
 *   prompt-cache writes at 1.25x the input price. The prefix our calls share
 *   (rubric + profile) is normally under the 4,096-token caching minimum, so
 *   those writes would be paid for and not read back.
 * - `documentMetadata.contentLayers` on a PDF. Gemini Helium sends page images
 *   without the embedded text unless both layers are requested; its siblings
 *   and the Gemini 3 models include the text by default.
 *
 * @param {Object} input
 * @param {string} input.model              Gemini model id (e.g. 'gemini-helium')
 * @param {string} input.prompt             User-message content
 * @param {string} input.apiKey             Google AI Studio API key (sent as a header)
 * @param {Object} [input.structuredOutput] Optional schema for forced JSON output
 * @param {Object}   input.structuredOutput.schema  JSON schema for the response
 * @param {string} [input.pdfBase64]        Optional base64-encoded PDF. When present, appended as
 *                                           an inlineData part after the text prompt.
 * @param {boolean} [input.lightThinking]  Ask for the model's lowest thinking level instead of
 *                                           its default. Thinking bills as output, and Google
 *                                           recommends the lowest level for classification and
 *                                           summarization.
 * @returns {{ url: string, headers: Object, body: Object }}
 */
export function buildGoogleRequest({
  model,
  prompt,
  apiKey,
  structuredOutput,
  pdfBase64,
  lightThinking,
}) {
  const { baseUrl, apiKeyHeader } = PROVIDERS.google;
  const url = `${baseUrl}/${encodeURIComponent(model)}:generateContent`;

  const { gemini4 = false, minThinkingLevel } = registryEntryByApiId(model) ?? {};

  const parts = [{ text: prompt }];
  if (pdfBase64) {
    parts.push({
      inlineData: { mimeType: 'application/pdf', data: pdfBase64 },
      ...(gemini4 ? { documentMetadata: { contentLayers: ['PAGE_IMAGE', 'PAGE_TEXT'] } } : {}),
    });
  }

  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {},
    ...(gemini4 ? { cacheControl: { mode: 'OFF' } } : {}),
  };
  if (lightThinking && minThinkingLevel) {
    body.generationConfig.thinkingConfig = { thinkingLevel: minThinkingLevel };
  }
  if (structuredOutput) {
    body.generationConfig.responseMimeType = 'application/json';
    body.generationConfig.responseSchema = sanitizeSchemaForGoogle(structuredOutput.schema);
  }
  return {
    url,
    headers: { 'content-type': 'application/json', [apiKeyHeader]: apiKey },
    body,
  };
}

/** Throw a typed RefusalError when Google declined the request. */
export function throwIfGoogleRefused(response) {
  const blockReason = response.promptFeedback?.blockReason;
  if (blockReason) {
    throw new RefusalError({
      provider: 'google',
      model: response.modelVersion ?? null,
      raw: blockReason,
      explanation: response.promptFeedback?.blockReasonMessage ?? null,
      message: `google blocked the prompt (${blockReason})`,
    });
  }
  const finishReason = response.candidates?.[0]?.finishReason;
  if (finishReason && GOOGLE_REFUSAL_FINISH_REASONS.has(finishReason)) {
    throw new RefusalError({
      provider: 'google',
      model: response.modelVersion ?? null,
      raw: finishReason,
      message: `google declined this request (finishReason: ${finishReason})`,
    });
  }
}

/** Billed tokens of a raw reply. */
export function readGoogleUsage({ usageMetadata }) {
  return {
    tokensIn: usageMetadata?.promptTokenCount ?? 0,
    tokensOut:
      (usageMetadata?.candidatesTokenCount ?? 0) + (usageMetadata?.thoughtsTokenCount ?? 0),
  };
}

/**
 * Parse a raw Google generateContent response into Aparture's normalized result.
 *
 * Concatenates all text parts from the first candidate. Reads token counts from
 * usageMetadata.promptTokenCount, and counts output as candidatesTokenCount
 * plus thoughtsTokenCount: Gemini 3.x and 4 think by default, and Google
 * bills thinking tokens at the output rate. Missing counts default to 0.
 * When `options.expectStructured` is true, parses the text body as JSON into
 * `structured` (Google returns structured output as JSON inside the text field,
 * not as a separate block like Anthropic's tool_use).
 *
 * @param {Object} response Raw Google API response
 * @param {Object} [options]
 * @param {boolean} [options.expectStructured=false] Parse text as JSON into structured field
 * @returns {{ text: string, tokensIn: number, tokensOut: number, structured?: any }}
 */
export function parseGoogleResponse(response, options = {}) {
  const candidates = response.candidates ?? [];
  const first = candidates[0];
  const parts = first?.content?.parts ?? [];
  const text = parts.map((p) => p.text ?? '').join('');
  const out = { text, ...readGoogleUsage(response) };
  // Content refusals are checked before (and independently of)
  // expectStructured: a safety block is a refusal whether or not the caller
  // wanted JSON back, and it must be typed so the retry ladder skips it —
  // re-asking a classifier that already said no just burns quota.
  throwIfGoogleRefused(response);
  const finishReason = first?.finishReason;

  // A cut-off reply is never a finished one, whether text or JSON was asked for.
  if (CUT_OFF_FINISH_REASONS.has(finishReason)) {
    throw truncatedReply('google', `(finishReason: ${finishReason})`, out.tokensOut);
  }
  if (options.expectStructured) {
    // Surface the real cause when Google returns no usable text — an empty
    // candidate would otherwise show up as an opaque "Unexpected end of
    // JSON input". (Safety blocks were already handled above as typed
    // refusals.)
    if (!text && finishReason !== 'STOP') {
      throw unusableReply(
        'google',
        `Google returned no structured output (finishReason: ${finishReason ?? 'no candidates'})`
      );
    }
    out.structured = parseStructuredText('google', 'Google structured response', text);
  }
  return out;
}
