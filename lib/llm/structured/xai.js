import { PROVIDERS } from '../providers.js';
import { ProviderError } from '../ProviderError.js';
import { RefusalError } from '../RefusalError.js';
import { pdfToPages } from '../pdfPages.js';
import { parseOpenAIResponsesResponse, readOpenAIUsage } from './openai.js';

/**
 * Build an HTTP request descriptor for the Grok API's Responses endpoint, which
 * xAI recommends over its deprecated Chat Completions. `store: false` turns off
 * xAI's default of saving responses for later retrieval.
 *
 * @param {Object} input
 * @param {string} input.model              Grok model id (e.g. 'grok-4.7')
 * @param {string} input.prompt             User-message text
 * @param {string} [input.pdfBase64]        Base64-encoded PDF, sent as pages before the prompt
 * @param {Object} [input.structuredOutput] Optional schema for forced JSON output
 * @param {string}   input.structuredOutput.name    Schema name
 * @param {Object}   input.structuredOutput.schema  JSON schema (root must be object)
 * @param {Object} [options]
 * @param {AbortSignal} [options.signal]    Ends the PDF conversion when it fires
 * @returns {Promise<{ url: string, headers: Object, body: Object }>}
 */
export async function buildXaiRequest(
  { model, prompt, pdfBase64, structuredOutput },
  { signal } = {}
) {
  const paper = pdfBase64 ? pageBlocks(await readPages(pdfBase64, signal)) : [];
  const body = {
    model,
    input: [{ role: 'user', content: [...paper, { type: 'input_text', text: prompt }] }],
    store: false,
  };
  if (structuredOutput) {
    const { name, schema } = structuredOutput;
    body.text = { format: { type: 'json_schema', name, schema } };
  }
  return {
    url: PROVIDERS.xai.baseUrl,
    headers: { 'content-type': 'application/json' },
    body,
  };
}

async function readPages(pdfBase64, signal) {
  try {
    return await pdfToPages(pdfBase64, { signal });
  } catch (err) {
    signal?.throwIfAborted();
    // 422 is not retried: the same file would fail again.
    throw new ProviderError({
      provider: 'xai',
      status: 422,
      message: `could not convert this PDF for Grok: ${err.message}`,
    });
  }
}

// The Grok API has no native PDF reading: a file attachment is only searched,
// so parts of a paper can go unread. Sending each page's text with a picture
// of the page puts the whole paper, figures included, in front of the model.
function pageBlocks(pages) {
  const blocks = [
    { type: 'input_text', text: `The paper's PDF follows, page by page (${pages.length} pages).` },
  ];
  for (const { page, text, image } of pages) {
    const note = image ? 'text, then an image of the page' : 'text only';
    blocks.push({ type: 'input_text', text: `[Page ${page}: ${note}]\n${text}` });
    if (image) blocks.push({ type: 'input_image', image_url: image, detail: 'high' });
  }
  return blocks;
}

/**
 * Billed tokens of a raw reply. xAI bills reasoning tokens as output, and its
 * own examples show them both inside and outside the output count. The total
 * always has them.
 */
export function readXaiUsage(response) {
  const usage = readOpenAIUsage(response);
  const total = response.usage?.total_tokens ?? 0;
  return { ...usage, tokensOut: Math.max(usage.tokensOut, total - usage.tokensIn) };
}

/** Parse a raw Grok reply. See parseOpenAIResponsesResponse for the options. */
export function parseXaiResponse(response, options = {}) {
  const error = typeof response.error === 'string' ? { message: response.error } : response.error;
  const refusal = xaiRefusalFrom(error?.message, response.model);
  if (refusal) throw refusal;
  return parseOpenAIResponsesResponse(
    { ...response, error },
    {
      ...options,
      provider: 'xai',
      readUsage: readXaiUsage,
    }
  );
}

/**
 * The refusal in an xAI error message, or null when the error is something else.
 *
 * xAI screens some prompts before generation and answers HTTP 403, the status
 * it also uses for a blocked key and an empty balance. Its documentation gives
 * no error code for a refusal, so the match is on the wording seen in public
 * bug reports.
 *
 * @param {string} [explanation]
 * @param {string} [model]
 * @returns {RefusalError|null}
 */
function xaiRefusalFrom(explanation, model) {
  const declined =
    /content violates usage guidelines|SAFETY_CHECK_TYPE_|can(?:['’]t|not) help with that/i;
  if (!declined.test(explanation ?? '')) return null;
  return new RefusalError({ provider: 'xai', model, raw: 'usage_guidelines', explanation });
}

/** The refusal in the body of a failed request, or null. xAI sends {error: 'message'}. */
export function readXaiRefusal(rawText, model) {
  try {
    return xaiRefusalFrom(JSON.parse(rawText).error, model);
  } catch {
    return null;
  }
}
