import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { openModelRequest } from '../../lib/llm/modelRequest.js';
import { renderTemplate } from '../../lib/llm/renderTemplate.js';
import { checkRoutePassword, resolveRouteAuth } from '../../lib/llm/resolveRouteAuth.js';
import { unusableReply } from '../../lib/llm/ProviderError.js';
import { normalizeArxivId } from '../../lib/arxiv/ids.js';
import { verdictFromClaims } from '../../lib/synthesis/audit.js';
import { renderCheckCorpus } from '../../lib/synthesis/checkCorpus.js';
import { MODEL_REGISTRY } from '../../utils/models.js';

// Zod schema for the hallucination check structured output
const CheckBriefingSchema = z.object({
  verdict: z.enum(['YES', 'MAYBE', 'NO']),
  justification: z.string(),
  flaggedClaims: z.array(
    z.object({
      excerpt: z.string(),
      paperArxivId: z.string(),
      severity: z.enum(['unsupported', 'uncertain']),
      concern: z.string(),
    })
  ),
});

function checkBriefingJsonSchema() {
  return {
    type: 'object',
    required: ['verdict', 'justification', 'flaggedClaims'],
    additionalProperties: false,
    properties: {
      verdict: { type: 'string', enum: ['YES', 'MAYBE', 'NO'] },
      justification: { type: 'string' },
      flaggedClaims: {
        type: 'array',
        items: {
          type: 'object',
          required: ['excerpt', 'paperArxivId', 'severity', 'concern'],
          additionalProperties: false,
          properties: {
            excerpt: { type: 'string' },
            paperArxivId: { type: 'string' },
            severity: { type: 'string', enum: ['unsupported', 'uncertain'] },
            concern: { type: 'string' },
          },
        },
      },
    },
  };
}

function auditResult({ verdict, justification, flaggedClaims }) {
  return {
    verdict: verdictFromClaims(flaggedClaims, verdict),
    justification,
    flaggedClaims: flaggedClaims.map((c) => ({
      ...c,
      paperArxivId: normalizeArxivId(c.paperArxivId),
    })),
  };
}

function renderBriefingText(briefing) {
  // Compact text rendering of the briefing for the audit prompt.
  const parts = [];
  if (briefing?.executiveSummary) {
    parts.push(`EXECUTIVE SUMMARY:\n${briefing.executiveSummary}`);
  }
  if (Array.isArray(briefing?.themes) && briefing.themes.length > 0) {
    parts.push(
      `THEMES:\n${briefing.themes
        .map(
          (t, i) =>
            `  ${i + 1}. ${t.title ?? ''}\n     paperIds: [${(t.paperIds ?? []).join(', ')}]\n     argument: ${t.argument ?? ''}`
        )
        .join('\n')}`
    );
  }
  if (Array.isArray(briefing?.papers) && briefing.papers.length > 0) {
    parts.push(
      `PAPERS:\n${briefing.papers
        .map(
          (p) =>
            `  - ${p.arxivId} "${p.title ?? ''}"\n     onelinePitch: ${p.onelinePitch ?? ''}\n     whyMatters: ${p.whyMatters ?? ''}`
        )
        .join('\n')}`
    );
  }
  if (Array.isArray(briefing?.debates) && briefing.debates.length > 0) {
    parts.push(
      `DEBATES:\n${briefing.debates
        .map(
          (d, i) =>
            `  ${i + 1}. ${d.title ?? ''}\n     paperIds: [${(d.paperIds ?? []).join(', ')}]\n     summary: ${d.summary ?? ''}`
        )
        .join('\n')}`
    );
  }
  if (Array.isArray(briefing?.longitudinal) && briefing.longitudinal.length > 0) {
    parts.push(
      `LONGITUDINAL:\n${briefing.longitudinal
        .map((l, i) => `  ${i + 1}. ${l.summary ?? JSON.stringify(l)}`)
        .join('\n')}`
    );
  }
  return parts.join('\n\n');
}

function buildRepairPrompt({ originalResponse, errors }) {
  return [
    'You previously emitted a briefing hallucination check that failed validation. Here is the original output:',
    '```json',
    JSON.stringify(originalResponse, null, 2),
    '```',
    '',
    'The following validation errors were detected:',
    errors.map((e) => `- ${e}`).join('\n'),
    '',
    'Please emit a corrected check that (a) conforms to the schema {verdict: "YES"|"MAYBE"|"NO", justification: string, flaggedClaims: [{excerpt, paperArxivId, severity: "unsupported"|"uncertain", concern}]}, (b) preserves the substance of your original audit. Respond with the corrected structured output.',
  ].join('\n');
}

// A request over about 85 papers passes Next.js' default 1 MB body limit.
export const config = {
  api: {
    bodyParser: { sizeLimit: '20mb' },
  },
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method not allowed' });
    return;
  }

  const {
    briefing,
    papers,
    model: briefingModel,
    provider,
    apiKey: clientApiKey,
    password,
    callModelMode,
  } = req.body ?? {};

  // Password gate runs before the body-field 400 so a wrong password is
  // always a 401, matching this route's original check ordering.
  const gate = checkRoutePassword({ apiKey: clientApiKey, password });
  if (!gate.ok) {
    res.status(gate.status).json({ error: gate.error });
    return;
  }

  if (!briefing || !Array.isArray(papers) || !briefingModel || !provider) {
    res.status(400).json({
      error: 'missing required fields: briefing, papers (array), model, provider',
    });
    return;
  }

  // Env-key resolution + callMode + fixture-aware credential check
  // (fixture mode skips the missing-credentials 401; see resolveRouteAuth).
  const auth = resolveRouteAuth({
    apiKey: clientApiKey,
    password,
    provider,
    callModelMode,
    messages: { missingCredentials: 'missing apiKey or password' },
  });
  if (!auth.ok) {
    res.status(auth.status).json({ error: auth.error });
    return;
  }
  const { apiKey, callMode } = auth;

  // Model ID translation (user-facing → apiId)
  const registryEntry = MODEL_REGISTRY[briefingModel];
  const modelApiId = registryEntry?.apiId ?? briefingModel;

  const { callModel, send, fail } = openModelRequest(res);
  try {
    const templatePath = path.resolve(process.cwd(), 'prompts', 'check-briefing.md');
    const template = await fs.readFile(templatePath, 'utf8');
    // Same corpus the writer saw: untruncated full reports, scoring
    // justifications and the user's engagement (see checkCorpus.js).
    const fullPrompt = renderTemplate(template, {
      briefing: renderBriefingText(briefing),
      papers: renderCheckCorpus(papers),
    });

    // The stable cache prefix is the template text before {{briefing}} (the static
    // instructions). The variable tail is the rendered briefing + papers content.
    const briefingSlotIdx = template.indexOf('{{briefing}}');
    const cachePrefix = briefingSlotIdx >= 0 ? template.slice(0, briefingSlotIdx) : '';

    // APARTURE_TEST_CHECK_PROMPT_OVERRIDE replaces the full prompt for fixture-based
    // tests. When active (or when running in fixture mode), disable caching so the
    // fixture hash keys only on {provider, model, prompt, apiKey} — a stable value.
    const promptOverride = process.env.APARTURE_TEST_CHECK_PROMPT_OVERRIDE;
    const isFixture = callMode.mode === 'fixture';
    const useCaching = provider === 'anthropic' && !promptOverride && !isFixture;
    const finalPrompt = promptOverride ?? fullPrompt;
    const variableTail = useCaching ? fullPrompt.slice(cachePrefix.length) : finalPrompt;

    const jsonSchema = checkBriefingJsonSchema();

    // First call
    const response = await callModel(
      {
        provider,
        model: modelApiId,
        prompt: useCaching ? variableTail : finalPrompt,
        apiKey,
        structuredOutput: {
          name: 'briefing_hallucination_check',
          description: 'Aparture briefing hallucination audit result',
          schema: jsonSchema,
        },
        ...(useCaching ? { cachePrefix, cacheable: true } : {}),
      },
      callMode
    );

    if (!response.structured) {
      throw unusableReply(provider, 'model did not return structured output');
    }

    // Validate
    const firstCheck = CheckBriefingSchema.safeParse(response.structured);
    if (firstCheck.success) {
      send(200, {
        ...auditResult(firstCheck.data),
        repaired: false,
      });
      return;
    }

    // Two-pass repair
    const firstErrors = firstCheck.error.issues.map(
      (i) => `schema: ${i.path.join('.')} ${i.message}`
    );
    const repairPrompt = buildRepairPrompt({
      originalResponse: response.structured,
      errors: firstErrors,
    });

    const repaired = await callModel(
      {
        provider,
        model: modelApiId,
        prompt: repairPrompt,
        apiKey,
        structuredOutput: {
          name: 'briefing_hallucination_check',
          description: 'Aparture briefing hallucination audit result',
          schema: jsonSchema,
        },
      },
      callMode
    );

    if (!repaired?.structured) {
      send(500, {
        error: 'repair callModel returned no structured output',
        originalValidationErrors: firstErrors,
      });
      return;
    }

    const secondCheck = CheckBriefingSchema.safeParse(repaired.structured);
    if (!secondCheck.success) {
      const secondErrors = secondCheck.error.issues.map(
        (i) => `schema: ${i.path.join('.')} ${i.message}`
      );
      send(500, {
        error: 'check-briefing validation failed after repair',
        originalValidationErrors: firstErrors,
        repairValidationErrors: secondErrors,
      });
      return;
    }

    send(200, {
      ...auditResult(secondCheck.data),
      repaired: true,
      originalValidationErrors: firstErrors,
    });
  } catch (err) {
    fail(err, 'check-briefing failed');
  }
}
