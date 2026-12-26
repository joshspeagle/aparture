import { correctBatchRows, readBatchRows } from '../../lib/llm/batchRows.js';
import { extractParsed } from '../../lib/llm/structured/extractParsed.js';
import { loadRubricPrompt, buildRetryPrompt } from '../../lib/llm/loadRubricPrompt.js';
import { openModelRequest } from '../../lib/llm/modelRequest.js';
import { checkRoutePassword, resolveRouteAuth } from '../../lib/llm/resolveRouteAuth.js';
import { DEFAULT_MODEL_ID, MODEL_REGISTRY } from '../../utils/models.js';

// Object-rooted schema (OpenAI strict json_schema rejects top-level arrays).
// Portable subset only; rowErrors enforces the value constraints.
function scoringResponseJsonSchema() {
  return {
    type: 'object',
    required: ['scores'],
    additionalProperties: false,
    properties: {
      scores: {
        type: 'array',
        items: {
          type: 'object',
          required: ['paperIndex', 'score', 'justification'],
          additionalProperties: false,
          properties: {
            paperIndex: { type: 'integer' },
            score: { type: 'number' },
            justification: { type: 'string' },
          },
        },
      },
    },
  };
}

function rowErrors(row) {
  const errors = [];
  if (typeof row.score !== 'number' || row.score < 0 || row.score > 10) {
    errors.push('score is not a valid number (0-10)');
  }
  if (typeof row.justification !== 'string' || row.justification.length < 10) {
    errors.push('justification is missing or too short');
  }
  return errors;
}

function formatPapersForBatch(papers) {
  return papers
    .map((p, idx) => `Paper ${idx + 1}: Title: ${p.title} Abstract: ${p.abstract}`)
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
    callModelMode,
  } = req.body ?? {};

  const modelToUse = model || DEFAULT_MODEL_ID;
  const modelConfig = MODEL_REGISTRY[modelToUse];
  const provider = (modelConfig?.provider ?? 'Google').toLowerCase();
  const modelApiId = modelConfig?.apiId ?? modelToUse;

  const authMessages = {
    invalidPassword: 'Invalid password',
    missingCredentials: 'missing credentials',
  };
  // Validate the password BEFORE the empty-papers shortcut so a bad
  // password never authenticates, but resolve the provider key AFTER it (in
  // resolveRouteAuth below). App.jsx's login probe POSTs `{ papers: [],
  // password }` with no model, so `provider` defaults to Google; resolving
  // the Google key here would 401 a user who only has CLAUDE_API_KEY /
  // OPENAI_API_KEY set. The empty-papers path needs no provider key at all —
  // it never calls the model.
  const gate = checkRoutePassword({ apiKey: clientApiKey, password }, { messages: authMessages });
  if (!gate.ok) {
    return res.status(gate.status).json({ error: gate.error });
  }

  // Early return if no papers to score (used by App.jsx to verify password
  // during login). Placed before the provider-credential check so a correct
  // password authenticates regardless of which provider key is configured.
  if (!papers || papers.length === 0) {
    return res.status(200).json({ scores: [], rawResponse: '[]' });
  }

  // Full ladder (key resolution + callMode + fixture-aware
  // missing-credentials check).
  const auth = resolveRouteAuth({
    apiKey: clientApiKey,
    password,
    provider,
    callModelMode,
    messages: authMessages,
  });
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }
  const { apiKey, callMode, isFixture } = auth;
  const cacheable = provider === 'anthropic';

  const expectedCount = papers.length;
  const structuredOutput = {
    name: 'scoring_response',
    description: 'Aparture batch paper scoring results',
    schema: scoringResponseJsonSchema(),
  };

  const { signal, callModel, send, fail } = openModelRequest(res);
  try {
    let responseText;
    const readRows = (result) =>
      readBatchRows(extractParsed(result), 'scores', expectedCount, rowErrors);

    const { cachePrefix, variableTail } = await loadRubricPrompt(
      'rubric-scoring.md',
      { profile: scoringCriteria ?? '' },
      { papers: formatPapersForBatch(papers) }
    );
    const promptOverride = process.env.APARTURE_TEST_PROMPT_OVERRIDE;
    const useCaching = cacheable && !isFixture && !promptOverride;
    // When not caching, the rubric + profile must be in `prompt` or the
    // model never sees them (variableTail alone is just the papers section).
    const finalPrompt = promptOverride ?? (useCaching ? variableTail : cachePrefix + variableTail);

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

    const reply = await correctBatchRows(readRows(result), signal, async (errors) => {
      console.log('Initial scoring response validation failed:', errors);
      const errorHint = [
        '',
        '# RETRY NOTICE',
        'Your previous output had these issues:',
        ...errors.map((e) => `- ${e}`),
        `Regenerate the complete response now. Return exactly ${expectedCount} scores,`,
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
      return readRows(correctedResult);
    });

    // The corrective call above is the route's one retry. Papers without a valid
    // row are left out of the reply, and the stage decides about them.
    if (reply.rows.length === 0) {
      return send(502, {
        error: 'scoring validation failed after correction',
        code: 'VALIDATION_FAILED',
        errors: reply.errors,
        rawResponse: responseText,
      });
    }

    send(200, {
      scores: reply.rows,
      rawResponse: responseText,
    });
  } catch (error) {
    fail(error, 'Failed to score abstracts');
  }
}
