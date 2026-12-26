// OpenRouter and the user's own model server. Both take OpenAI's Chat
// Completions requests, for many models that behave less alike than one
// provider's own.

import { extractJsonFromLlmOutput } from '../../../utils/json.js';
import { registryEntryByApiId } from '../../../utils/models.js';
import { readOwnServer } from '../ownServer.js';
import { pdfToParts } from '../pdfPages.js';
import { PROVIDERS } from '../providers.js';
import {
  FAILURE_CODES,
  ProviderError,
  classifyProviderFailure,
  parseStructuredText,
  unusableReply,
} from '../ProviderError.js';
import { RefusalError } from '../RefusalError.js';
import { estimateTokens } from '../tokenBudget.js';
import { buildOpenAIRequest, parseOpenAIResponse, readOpenAIUsage } from './openai.js';

// OpenRouter holds back credit for the longest reply a request allows, which
// for these models is over 500,000 tokens unless the request sets a limit.
const OPENROUTER_MAX_TOKENS = 64_000;

// What one page picture costs in tokens, on the high side. Vision models differ.
const TOKENS_PER_IMAGE = 1500;

// Tokens of the context left free for the reply.
const REPLY_ROOM = 2000;

// The estimate counts 4 characters per token. The longest tokens measured on
// aparture's prompts were 5 characters on average, so a server that counts less
// than this share of the estimate did not read the whole prompt.
const LEAST_SHARE_READ = 0.72;

// Servers that hold a model to a schema do it by restricting its next token, and
// do not show it the schema. Some ignore `response_format`.
const withSchema = (prompt, { schema }) =>
  `${prompt}\n\nReply with JSON alone, in the form of this JSON Schema:\n${JSON.stringify(schema)}`;

async function chatRequest(input, { provider, url, maxImages, signal }) {
  const { model, pdfBase64, structuredOutput } = input;
  const prompt = structuredOutput ? withSchema(input.prompt, structuredOutput) : input.prompt;
  const request = { ...buildOpenAIRequest({ model, prompt, structuredOutput }), url };
  if (pdfBase64) {
    const pages = await pdfToParts(pdfBase64, { provider, maxImages, signal });
    request.textOnly = !pages.some(({ image }) => image);
    request.body.messages[0].content = [...pages, { text: prompt }].map(({ text, image }) =>
      image ? { type: 'image_url', image_url: { url: image } } : { type: 'text', text }
    );
  }
  return request;
}

/**
 * Build a request for OpenRouter. It goes only to hosts that do not keep
 * prompts for training and that support everything the request asks for, the
 * JSON schema included.
 *
 * @param {Object} input  callModel's input
 * @param {{signal?: AbortSignal}} [options]
 */
export async function buildOpenRouterRequest(input, { signal } = {}) {
  // What a model named in .env.local accepts is not known, so it gets text only
  // and its own defaults.
  const registered = registryEntryByApiId(input.model);
  const request = await chatRequest(input, {
    provider: 'openrouter',
    url: PROVIDERS.openrouter.baseUrl,
    maxImages: registered ? undefined : 0,
    signal,
  });
  request.body.provider = { data_collection: 'deny', require_parameters: true };
  if (registered) request.body.max_tokens = OPENROUTER_MAX_TOKENS;
  // Left alone, the Muse models reason at their highest level.
  if (registered?.reasoningEffort) {
    request.body.reasoning = { effort: input.lightThinking ? 'low' : 'high' };
  }
  return request;
}

/**
 * Build a request for the user's own server, or refuse one that is longer than
 * the server's context. Some servers cut such a prompt without an error.
 */
export async function buildOwnServerRequest(input, { signal } = {}) {
  const { error, baseUrl, context, maxImages } = readOwnServer();
  if (error) throw new ProviderError({ provider: 'own-server', status: 400, message: error });
  const request = await chatRequest(input, {
    provider: 'own-server',
    url: `${baseUrl}/chat/completions`,
    maxImages,
    signal,
  });
  const { content } = request.body.messages[0];
  const parts = typeof content === 'string' ? [{ text: content }] : content;
  const textTokens = estimateTokens({ text: parts.map((part) => part.text ?? '').join('') });
  const images = parts.filter((part) => part.image_url).length;
  const tokens = textTokens + images * TOKENS_PER_IMAGE + REPLY_ROOM;
  if (tokens > context) {
    throw new ProviderError({
      provider: 'own-server',
      status: 413,
      message: `own-server: this request needs about ${tokens} tokens with its reply, and the context is set to ${context}. Raise the context length on your model server, then set APARTURE_LLM_CONTEXT to the same number`,
    });
  }
  return { ...request, textTokens, context };
}

/** Billed tokens of OpenRouter's raw reply, and what it charged in US dollars. */
export function readOpenRouterUsage(response) {
  const usage = readOpenAIUsage(response);
  const cost = response.usage?.cost;
  return Number.isFinite(cost) ? { ...usage, cost } : usage;
}

const END_OF_REASONING = '</think>';

// A model can wrap its answer in its reasoning or in a code fence when the
// server does not separate them. A clean reply is left as it is.
function answerIn(content, expectStructured) {
  const end = content.trimStart().startsWith('{') ? -1 : content.indexOf(END_OF_REASONING);
  const answer = end < 0 ? content : content.slice(end + END_OF_REASONING.length).trimStart();
  if (!expectStructured) return answer;
  try {
    JSON.parse(answer);
    return answer;
  } catch {
    return extractJsonFromLlmOutput(answer);
  }
}

function parseChatResponse(provider, response, { expectStructured = false, request }) {
  const [choice] = response.choices ?? [];
  // A failure after the request was accepted is an HTTP 200 with its cause inside.
  const error = response.error ?? choice?.error;
  if (error) {
    const rawText = JSON.stringify({ error });
    const refusal = provider === 'openrouter' && readOpenRouterRefusal(rawText, response.model);
    if (refusal) throw refusal;
    const code = Number(error.code);
    const status = code >= 400 && code <= 599 ? code : 502;
    throw new ProviderError({
      provider,
      status,
      code: classifyProviderFailure({ status, rawText }),
      message: `${provider}: ${typeof error === 'string' ? error : (error.message ?? rawText)}`,
    });
  }
  if (choice?.finish_reason === 'error') {
    throw unusableReply(provider, `${provider}: the model stopped with an error`);
  }
  // Some services send the text in parts.
  if (Array.isArray(choice?.message?.content)) {
    choice.message.content = choice.message.content.map((part) => part?.text ?? '').join('');
  }
  const result = parseOpenAIResponse(response, { provider });
  const text = answerIn(result.text, expectStructured);
  const out = { ...result, text };
  if (provider === 'openrouter') Object.assign(out, readOpenRouterUsage(response));
  // The model got a PDF without its figures.
  if (request?.textOnly) out.textOnly = true;
  if (expectStructured) {
    out.structured = parseStructuredText(provider, `${provider} structured response`, text);
  }
  return out;
}

export const parseOpenRouterResponse = (response, options = {}) =>
  parseChatResponse('openrouter', response, options);

/** Parse a raw reply, or refuse one to a prompt that the server cut short. */
export function parseOwnServerResponse(response, options = {}) {
  const { prompt_tokens: read = 0, completion_tokens: written = 0 } = response.usage ?? {};
  const { textTokens, context } = options.request ?? {};
  if (read + written >= context) {
    // The reply was cut off, or the server dropped part of the prompt to go on.
    throw new ProviderError({
      provider: 'own-server',
      status: 502,
      code: FAILURE_CODES.OUTPUT_TRUNCATED,
      message: `own-server: the prompt and the reply took ${read + written} tokens, which fills the context of ${context}, so the reply was discarded. Raise the context length on your model server, and set APARTURE_LLM_CONTEXT to the same number`,
    });
  }
  if (read > 0 && read < textTokens * LEAST_SHARE_READ) {
    throw new ProviderError({
      provider: 'own-server',
      status: 413,
      message: `own-server: the model read ${read} tokens of a prompt of about ${textTokens}, so its answer was discarded. APARTURE_LLM_CONTEXT is probably higher than the context length on your model server`,
    });
  }
  return parseChatResponse('own-server', response, options);
}

/** The refusal in the body of a failed request, or null. OpenRouter answers 403. */
export function readOpenRouterRefusal(rawText, model) {
  try {
    const { message, metadata } = JSON.parse(rawText).error;
    if (!metadata?.reasons?.length && !metadata?.flagged_input) return null;
    return new RefusalError({
      provider: 'openrouter',
      model,
      raw: 'moderation',
      explanation: message,
    });
  } catch {
    return null;
  }
}
