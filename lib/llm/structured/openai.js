import { PROVIDERS } from '../providers.js';
import { ProviderError, parseStructuredText, truncatedReply } from '../ProviderError.js';
import { RefusalError } from '../RefusalError.js';

/**
 * Build an HTTP request descriptor for the OpenAI Chat Completions API.
 *
 * Uses the OpenAI strict JSON schema mode for structured output: when
 * `structuredOutput` is provided, response_format is set to a json_schema
 * with strict: true, which forces the model to return JSON conforming to
 * the schema.
 *
 * @param {Object} input
 * @param {string} input.model              OpenAI model id (e.g. 'gpt-5.4')
 * @param {string} input.prompt             User-message content
 * @param {Object} [input.structuredOutput] Optional schema for forced JSON output
 * @param {string}   input.structuredOutput.name    Schema name (also used as the json_schema name)
 * @param {Object}   input.structuredOutput.schema  JSON schema for the response
 * @returns {{ url: string, headers: Object, body: Object }}
 */
export function buildOpenAIRequest({ model, prompt, structuredOutput }) {
  const body = {
    model,
    messages: [{ role: 'user', content: prompt }],
  };
  if (structuredOutput) {
    body.response_format = {
      type: 'json_schema',
      json_schema: {
        name: structuredOutput.name,
        strict: true,
        schema: structuredOutput.schema,
      },
    };
  }
  return {
    url: PROVIDERS.openai.baseUrl,
    headers: { 'content-type': 'application/json' },
    body,
  };
}

/** Billed tokens of a raw reply. Chat Completions and Responses name them differently. */
export function readOpenAIUsage({ usage }) {
  const out = {
    tokensIn: usage?.prompt_tokens ?? usage?.input_tokens ?? 0,
    tokensOut: usage?.completion_tokens ?? usage?.output_tokens ?? 0,
  };
  const details = usage?.prompt_tokens_details ?? usage?.input_tokens_details;
  if (details?.cached_tokens > 0) out.cacheReadTok = details.cached_tokens;
  return out;
}

/**
 * Parse a raw OpenAI Chat Completions response into Aparture's normalized result.
 *
 * Reads the first choice's message content as text, and token counts from
 * `usage.prompt_tokens` / `usage.completion_tokens`. When
 * `options.expectStructured` is true, parses the text body as JSON into
 * `structured` (OpenAI returns structured output as JSON inside the text
 * field when response_format is json_schema). When the provider reports
 * prompt-cache metrics via `usage.prompt_tokens_details.cached_tokens > 0`,
 * surfaces it as `cacheReadTok` (omitted otherwise).
 *
 * @param {Object} response Raw OpenAI API response
 * @param {Object} [options]
 * @param {boolean} [options.expectStructured=false] Parse text as JSON into structured field
 * @param {string} [options.provider='openai']
 * @returns {{ text: string, tokensIn: number, tokensOut: number, structured?: any,
 *            cacheReadTok?: number }}
 */
export function parseOpenAIResponse(
  response,
  { expectStructured = false, provider = 'openai' } = {}
) {
  const choices = response.choices ?? [];
  // Chat Completions signals a decline two ways: `finish_reason:
  // "content_filter"` (the moderation layer cut the response) and a non-null
  // `message.refusal` string (the model itself declined, which is what
  // structured-output requests get). Either is a refusal.
  const refusalText = choices[0]?.message?.refusal;
  const finishReason = choices[0]?.finish_reason;
  if (finishReason === 'content_filter' || (typeof refusalText === 'string' && refusalText)) {
    throw new RefusalError({
      provider,
      model: response.model ?? null,
      raw: finishReason === 'content_filter' ? 'content_filter' : 'refusal',
      explanation: typeof refusalText === 'string' ? refusalText : null,
    });
  }
  const text = choices[0]?.message?.content ?? '';
  const out = { text, ...readOpenAIUsage(response) };
  if (finishReason === 'length') {
    throw truncatedReply(provider, '(finish_reason: length)', out.tokensOut);
  }
  if (expectStructured) {
    out.structured = parseStructuredText(provider, 'OpenAI structured response', text);
  }
  return out;
}

/**
 * Build an HTTP request descriptor for the OpenAI Responses API (/v1/responses).
 *
 * Used when the caller supplies PDF content (pdfBase64). The Responses API
 * accepts native file attachments via the `input_file` content type, unlike
 * the Chat Completions API which is text-only.
 *
 * Structured output in the Responses API uses `text.format.json_schema` (NOT
 * `response_format` like Chat Completions). Same strict-mode constraints apply:
 * the root schema must be an object (top-level arrays rejected).
 *
 * @param {Object} input
 * @param {string} input.model              OpenAI model id (e.g. 'gpt-5.4')
 * @param {string} input.prompt             User-message text (analysis instruction)
 * @param {string} input.pdfBase64          Base64-encoded PDF bytes (no data-URI prefix)
 * @param {Object} [input.structuredOutput] Optional schema for forced JSON output
 * @param {string}   input.structuredOutput.name    Schema name
 * @param {Object}   input.structuredOutput.schema  JSON schema (root must be object)
 * @returns {{ url: string, headers: Object, body: Object }}
 */
export function buildOpenAIResponsesRequest({ model, prompt, pdfBase64, structuredOutput }) {
  const body = {
    model,
    input: [
      {
        role: 'user',
        content: [
          {
            type: 'input_file',
            filename: 'research_paper.pdf',
            file_data: `data:application/pdf;base64,${pdfBase64}`,
          },
          { type: 'input_text', text: prompt },
        ],
      },
    ],
  };
  if (structuredOutput) {
    body.text = {
      format: {
        type: 'json_schema',
        name: structuredOutput.name,
        strict: true,
        schema: structuredOutput.schema,
      },
    };
  }
  return {
    url: 'https://api.openai.com/v1/responses',
    headers: { 'content-type': 'application/json' },
    body,
  };
}

/**
 * Parse a raw Responses API reply into Aparture's normalized result. xAI's
 * replies have the same form (see xai.js).
 *
 * The Responses endpoint returns an `output` array of output items. Each item
 * with `type === 'message'` contains a `content` array; the text is the
 * final-answer message's text parts, joined. Token counts are under
 * `usage.input_tokens` and `usage.output_tokens` (not `prompt_tokens` /
 * `completion_tokens`), and cached ones under `usage.input_tokens_details`.
 *
 * When `options.expectStructured` is true, parses the text body as JSON into
 * `structured` (the Responses API returns structured output as JSON text when
 * text.format.json_schema is set, same as Chat Completions).
 *
 * @param {Object} response Raw Responses API reply
 * @param {Object} [options]
 * @param {boolean} [options.expectStructured=false] Parse text as JSON into structured field
 * @param {string} [options.provider='openai']
 * @param {Function} [options.readUsage=readOpenAIUsage]
 * @returns {{ text: string, tokensIn: number, tokensOut: number, structured?: any,
 *            cacheReadTok?: number }}
 */
export function parseOpenAIResponsesResponse(
  response,
  { expectStructured = false, provider = 'openai', readUsage = readOpenAIUsage } = {}
) {
  const outputItems = response.output ?? [];
  // Reasoning models can emit a `phase: "commentary"` message before the
  // `phase: "final_answer"` one. The answer is the final-answer message, or
  // failing a phase label, the last message item.
  const messages = outputItems.filter((item) => item.type === 'message');
  const messageItem =
    messages.find((item) => item.phase === 'final_answer') ?? messages.at(-1) ?? outputItems[0];
  // The Responses API expresses a decline as a `refusal` content block on
  // the message item, or as an incomplete response with reason
  // "content_filter". Shape differs from Chat Completions, so it needs its
  // own check rather than sharing the one above.
  const refusalBlock = messageItem?.content?.find((c) => c?.type === 'refusal');
  const incompleteReason = response.incomplete_details?.reason;
  if (refusalBlock || incompleteReason === 'content_filter') {
    throw new RefusalError({
      provider,
      model: response.model ?? null,
      raw: refusalBlock ? 'refusal' : 'content_filter',
      explanation: refusalBlock?.refusal ?? null,
    });
  }
  // A failed response is an HTTP 200 whose cause is in `error`.
  if (response.status === 'failed') {
    const { code, message } = response.error ?? {};
    throw new ProviderError({
      provider,
      status: code === 'rate_limit_exceeded' ? 429 : 502,
      message: `${provider}: ${message ?? 'the response failed without a reason'}`,
    });
  }
  const text = (messageItem?.content ?? []).map((part) => part?.text ?? '').join('');
  const out = { text, ...readUsage(response) };
  if (incompleteReason) {
    throw truncatedReply(provider, `(${incompleteReason})`, out.tokensOut);
  }
  if (expectStructured) {
    out.structured = parseStructuredText(provider, `${provider} Responses structured output`, text);
  }
  return out;
}
