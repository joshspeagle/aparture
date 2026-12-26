import { callModel } from '../../lib/llm/callModel.js';
import { correctBatchRows, readBatchRows } from '../../lib/llm/batchRows.js';
import { extractParsed } from '../../lib/llm/structured/extractParsed.js';
import { loadRubricPrompt, buildRetryPrompt } from '../../lib/llm/loadRubricPrompt.js';
import { sendProviderErrorResponse } from '../../lib/llm/ProviderError.js';
import { sendRefusalErrorResponse } from '../../lib/llm/RefusalError.js';
import { resolveRouteAuth } from '../../lib/llm/resolveRouteAuth.js';
import { createUsageAccumulator } from '../../lib/llm/usageAccumulator.js';
import { DEFAULT_MODEL_ID, MODEL_REGISTRY } from '../../utils/models.js';

// Object-rooted schema (OpenAI strict json_schema rejects top-level arrays).
// Portable subset only; rowErrors enforces the value constraints.
function rescoreResponseJsonSchema() {
  return {
    type: 'object',
    required: ['rescores'],
    additionalProperties: false,
    properties: {
      rescores: {
        type: 'array',
        items: {
          type: 'object',
          required: ['paperIndex', 'adjustedScore', 'adjustmentReason', 'confidence'],
          additionalProperties: false,
          properties: {
            paperIndex: { type: 'integer' },
            adjustedScore: { type: 'number' },
            adjustmentReason: { type: 'string' },
            confidence: { type: 'string', enum: ['HIGH', 'MEDIUM', 'LOW'] },
          },
        },
      },
    },
  };
}

function rowErrors(row) {
  const errors = [];
  if (typeof row.adjustedScore !== 'number' || row.adjustedScore < 0 || row.adjustedScore > 10) {
    errors.push('adjustedScore is not a valid number (0-10)');
  }
  if (typeof row.adjustmentReason !== 'string' || row.adjustmentReason.length < 10) {
    errors.push('adjustmentReason is missing or too short');
  }
  if (!['HIGH', 'MEDIUM', 'LOW'].includes(row.confidence)) {
    errors.push('confidence must be HIGH, MEDIUM, or LOW');
  }
  return errors;
}

function formatPapersForBatch(papers) {
  return papers
    .map(
      (p, idx) => `
Paper ${idx + 1}:
Title: ${p.title}
Abstract: ${p.abstract}
Initial Score: ${p.initialScore}/10
Initial Justification: ${p.initialJustification}
`
    )
    .join('\n');
}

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
    correctionPrompt,
    callModelMode,
  } = req.body ?? {};

  const modelToUse = model || DEFAULT_MODEL_ID;
  const modelConfig = MODEL_REGISTRY[modelToUse];
  const provider = (modelConfig?.provider ?? 'Google').toLowerCase();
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
  const expectedCount = (papers ?? []).length;

  // Empty batch is a no-op: a real call would render an empty papers section,
  // fail count validation on any model output, retry, and 502 — billing two
  // calls for nothing. Mirrors score-abstracts' early return.
  if (!correctionPrompt && expectedCount === 0) {
    return res.status(200).json({ rescores: [], rawResponse: '[]' });
  }

  const structuredOutput = {
    name: 'rescore_response',
    description: 'Aparture batch paper rescoring results',
    schema: rescoreResponseJsonSchema(),
  };

  try {
    let responseText;
    let reply;
    const readRows = (result) =>
      readBatchRows(extractParsed(result), 'rescores', expectedCount, rowErrors);

    // Token usage summed across every provider call this request makes
    // (initial + backend auto-correction), returned on the 200 body so the
    // client can accumulate per-stage cost.
    const { usage, addUsage } = createUsageAccumulator();

    if (correctionPrompt) {
      const finalPrompt = process.env.APARTURE_TEST_PROMPT_OVERRIDE ?? correctionPrompt;
      const result = await callModel(
        {
          provider,
          model: modelApiId,
          prompt: finalPrompt,
          cachePrefix: '',
          cacheable: false,
          apiKey,
          structuredOutput,
        },
        callMode
      );
      responseText = result.text;
      reply = readRows(result);
      addUsage(result);
    } else {
      const { cachePrefix, variableTail } = await loadRubricPrompt(
        'rubric-rescoring.md',
        { profile: scoringCriteria ?? '' },
        { papers: formatPapersForBatch(papers ?? []) }
      );
      const promptOverride = process.env.APARTURE_TEST_PROMPT_OVERRIDE;
      const useCaching = cacheable && !isFixture && !promptOverride;
      // When not caching, the rubric + profile must be in `prompt` or the
      // model never sees them (variableTail alone is just the papers section).
      const finalPrompt =
        promptOverride ?? (useCaching ? variableTail : cachePrefix + variableTail);

      const result = await callModel(
        {
          provider,
          model: modelApiId,
          prompt: finalPrompt,
          cachePrefix: useCaching ? cachePrefix : '',
          cacheable: useCaching,
          apiKey,
          structuredOutput,
        },
        callMode
      );
      responseText = result.text;
      addUsage(result);

      reply = await correctBatchRows(readRows(result), async (errors) => {
        console.log('Initial rescore response validation failed:', errors);
        const errorHint = [
          '',
          '# RETRY NOTICE',
          'Your previous output had these issues:',
          ...errors.map((e) => `- ${e}`),
          `Regenerate the complete response now. Return exactly ${expectedCount} rescores,`,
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
            prompt: retryPrompt,
            cachePrefix: '',
            cacheable: false,
            apiKey,
            structuredOutput,
          },
          callMode
        );
        responseText = correctedResult.text;
        addUsage(correctedResult);
        return readRows(correctedResult);
      });
    }

    // The corrective call above is the route's one retry. Papers without a valid
    // row are left out of the reply, and the stage decides about them.
    if (reply.rows.length === 0) {
      return res.status(502).json({
        error: 'rescore validation failed after correction',
        code: 'VALIDATION_FAILED',
        errors: reply.errors,
        rawResponse: responseText,
      });
    }

    res.status(200).json({
      rescores: reply.rows,
      rawResponse: responseText,
      tokensIn: usage.tokensIn,
      tokensOut: usage.tokensOut,
      cacheReadTok: usage.cacheReadTok,
    });
  } catch (error) {
    console.error('Error rescoring abstracts:', error);
    if (sendRefusalErrorResponse(res, error)) return;
    if (sendProviderErrorResponse(res, error)) return;
    res.status(500).json({
      error: 'Failed to rescore abstracts',
      details: error.message,
    });
  }
}
