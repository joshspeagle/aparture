import { correctBatchRows, readBatchRows } from '../../lib/llm/batchRows.js';
import { extractParsed } from '../../lib/llm/structured/extractParsed.js';
import { loadRubricPrompt, buildRetryPrompt } from '../../lib/llm/loadRubricPrompt.js';
import { openModelRequest } from '../../lib/llm/modelRequest.js';
import { formatPaperBatch } from '../../lib/llm/paperBatch.js';
import { PROVIDERS } from '../../lib/llm/providers.js';
import { resolveRouteAuth } from '../../lib/llm/resolveRouteAuth.js';
import { DEFAULT_MODEL_ID, getModel, providerKeyForModel } from '../../utils/models.js';

// Object-rooted schema (OpenAI strict json_schema rejects top-level arrays).
// Portable subset only: type/properties/required/items/enum + additionalProperties
// (Google adapter strips additionalProperties; Anthropic + OpenAI require it).
// Anthropic and OpenAI answer 400 to numeric and length constraints in a strict
// schema, so readBatchRows and rowErrors check those.
function filterResponseJsonSchema() {
  return {
    type: 'object',
    required: ['verdicts'],
    additionalProperties: false,
    properties: {
      verdicts: {
        type: 'array',
        items: {
          type: 'object',
          required: ['paperIndex', 'verdict', 'summary', 'justification'],
          additionalProperties: false,
          properties: {
            paperIndex: { type: 'integer' },
            verdict: { type: 'string', enum: ['YES', 'NO', 'MAYBE'] },
            summary: { type: 'string' },
            justification: { type: 'string' },
          },
        },
      },
    },
  };
}

function rowErrors(row) {
  const errors = [];
  if (!['YES', 'NO', 'MAYBE'].includes(row.verdict)) {
    errors.push(`verdict must be YES, NO, or MAYBE (got: ${row.verdict})`);
  }
  for (const field of ['summary', 'justification']) {
    if (typeof row[field] !== 'string' || row[field].trim().length === 0) {
      errors.push(`${field} must be a non-empty string`);
    }
  }
  return errors;
}

const formatPaper = (p) => `Title: ${p.title}\nAbstract: ${p.abstract || 'No abstract available'}`;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const {
    papers,
    scoringCriteria,
    password,
    apiKey: clientApiKey,
    model,
    callModelMode,
  } = req.body ?? {};

  const modelToUse = model || DEFAULT_MODEL_ID;
  const modelConfig = getModel(modelToUse);
  const provider = providerKeyForModel(modelToUse);
  const modelApiId = modelConfig?.apiId ?? modelToUse;

  const auth = resolveRouteAuth({
    apiKey: clientApiKey,
    password,
    provider,
    callModelMode,
    messages: { invalidPassword: 'Invalid password', missingCredentials: 'missing credentials' },
  });
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }
  const { apiKey, callMode, isFixture } = auth;
  const cacheable = provider === 'anthropic';
  // A YES/NO/MAYBE verdict needs little reasoning, and thinking bills as output.
  const lightThinking = PROVIDERS[provider]?.lightThinking ? { lightThinking: true } : {};
  const expectedCount = (papers ?? []).length;

  // Empty batch is a no-op: a real call would render an empty papers section,
  // fail count validation on any model output, retry, and 502 — billing two
  // calls for nothing. Mirrors score-abstracts' early return.
  if (expectedCount === 0) {
    return res.status(200).json({ verdicts: [], rawResponse: '[]' });
  }

  const structuredOutput = {
    name: 'filter_response',
    description: 'Aparture quick-filter batch verdicts',
    schema: filterResponseJsonSchema(),
  };

  const { signal, callModel, send, fail } = openModelRequest(res);
  try {
    let responseText;
    const readRows = (result) =>
      readBatchRows(extractParsed(result), 'verdicts', expectedCount, rowErrors);

    // Normal path: cached prefix + variable tail.
    const { cachePrefix, variableTail } = await loadRubricPrompt(
      'rubric-filter.md',
      { profile: scoringCriteria ?? '' },
      { papers: formatPaperBatch(papers, formatPaper) }
    );
    const promptOverride = process.env.APARTURE_TEST_PROMPT_OVERRIDE;
    const useCaching = cacheable && !isFixture && !promptOverride;
    // When caching: LLM receives `cachePrefix` + `prompt` as separate blocks.
    // When NOT caching: the rubric + profile must be included in `prompt` or
    // the model never sees them. `variableTail` alone is just the papers
    // section ("Papers to screen:\n<papers>").
    const finalPrompt = promptOverride ?? (useCaching ? variableTail : cachePrefix + variableTail);

    const result = await callModel(
      {
        provider,
        model: modelApiId,
        ...lightThinking,
        prompt: finalPrompt,
        cachePrefix: useCaching ? cachePrefix : '',
        cacheable: useCaching,
        apiKey,
        structuredOutput,
      },
      callMode
    );
    responseText = result.text;

    // Backend auto-correction: if the first response fails validation, re-run
    // with the ORIGINAL prompt body (papers + profile) plus an error hint so
    // the model still has the full context. The old design passed only the
    // broken prose to the correction call, which forced it to fabricate
    // verdicts blindly.
    const reply = await correctBatchRows(readRows(result), signal, async (errors) => {
      console.log('Initial filter response validation failed:', errors);
      const errorHint = [
        '',
        '# RETRY NOTICE',
        'Your previous output had these issues:',
        ...errors.map((e) => `- ${e}`),
        `Regenerate the complete response now. Return exactly ${expectedCount} verdicts,`,
        'one per paper in the input list above, with paperIndex values 1..' + expectedCount + '.',
      ].join('\n');
      // Retry is always uncached, so the body must be self-contained: it
      // always inlines the rubric + profile prefix (the Anthropic adapter
      // ignores cachePrefix when cacheable is false, so cachePrefix here
      // would be silently dropped for live Anthropic). See buildRetryPrompt.
      const retryBody = buildRetryPrompt({ promptOverride, cachePrefix, variableTail });
      const retryPrompt = retryBody + errorHint;
      const correctedResult = await callModel(
        {
          provider,
          model: modelApiId,
          ...lightThinking,
          prompt: retryPrompt,
          cachePrefix: '',
          cacheable: false, // don't write cache for retry
          apiKey,
          structuredOutput,
        },
        callMode
      );
      responseText = correctedResult.text;
      return readRows(correctedResult);
    });

    // The corrective call above is the route's one retry. Papers without a valid
    // row are left out of the reply, and the stage decides about them.
    if (reply.rows.length === 0) {
      return send(502, {
        error: 'filter validation failed after correction',
        code: 'VALIDATION_FAILED',
        errors: reply.errors,
        rawResponse: responseText,
      });
    }

    send(200, {
      verdicts: reply.rows,
      rawResponse: responseText,
    });
  } catch (error) {
    fail(error, 'Failed to filter papers');
  }
}
