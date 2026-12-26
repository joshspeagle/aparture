// The filter and quick-summary routes ask Gemini for its lowest thinking level;
// Gemini 4 otherwise thinks at length by default and bills it as output. These
// run in live mode with providerPost mocked, so they check the request itself.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

vi.mock('../../lib/llm/providerPost.js', () => ({ providerPost: vi.fn() }));

import { providerPost } from '../../lib/llm/providerPost.js';
import quickFilter from '../../pages/api/quick-filter.js';
import quickSummary from '../../pages/api/analyze-pdf-quick.js';
import scoreAbstracts from '../../pages/api/score-abstracts.js';

const paper = { arxivId: '2504.99999', title: 'T', authors: ['A'], abstract: 'B' };

async function requestBodyFor(handler, body) {
  providerPost.mockReset().mockResolvedValue({
    ok: true,
    json: async () => ({ candidates: [{ content: { parts: [{ text: '{}' }] } }] }),
  });
  const res = { status: () => res, json: () => res };
  await handler({ method: 'POST', body: { apiKey: 'test-key', ...body } }, res);
  expect(providerPost).toHaveBeenCalled();
  return providerPost.mock.calls.map(([, init]) => JSON.parse(init.body));
}

describe('Gemini thinking level per stage', () => {
  beforeEach(() => {
    for (const method of ['log', 'warn', 'error']) {
      vi.spyOn(console, method).mockImplementation(() => {});
    }
  });
  afterEach(() => vi.restoreAllMocks());

  const minimal = { thinkingLevel: 'minimal' };

  it('is minimal for the filter, its automatic retry and its correction call', async () => {
    const batch = { papers: [paper], scoringCriteria: 'C', model: 'gemini-helium' };
    // An empty reply fails validation, so the route asks a second time.
    const first = await requestBodyFor(quickFilter, batch);
    expect(first.map((b) => b.generationConfig.thinkingConfig)).toEqual([minimal, minimal]);
    const [correction] = await requestBodyFor(quickFilter, { ...batch, correctionPrompt: 'Fix' });
    expect(correction.generationConfig.thinkingConfig).toEqual(minimal);
  });

  it('is minimal for quick summaries', async () => {
    const [body] = await requestBodyFor(quickSummary, {
      paper,
      fullReport: 'R',
      provider: 'google',
      model: 'gemini-helium',
    });
    expect(body.generationConfig.thinkingConfig).toEqual(minimal);
  });

  it('is left to the model for scoring', async () => {
    const [body] = await requestBodyFor(scoreAbstracts, {
      papers: [paper],
      scoringCriteria: 'C',
      model: 'gemini-helium',
    });
    expect(body.generationConfig.thinkingConfig).toBeUndefined();
  });
});
