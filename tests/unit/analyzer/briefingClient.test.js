import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  callCheckBriefing,
  callSynthesize,
  collectReaderNotes,
  formatAuthorsForPrompt,
  generateQuickSummaries,
  runBriefingGeneration,
} from '../../../lib/analyzer/briefingClient.js';
import { getLLMBarrier, _resetLLMBarriers } from '../../../lib/analyzer/rateLimit.js';
import { localDateStr } from '../../../lib/dates.js';
import { MockAPITester } from '../../../lib/analyzer/mockApi.js';
import { validateBriefing } from '../../../lib/synthesis/validator.js';
import { PLACEHOLDER_PITCH } from '../../../lib/synthesis/audit.js';

beforeEach(() => {
  _resetLLMBarriers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const baseArgs = {
  briefingObj: { executiveSummary: 'x', themes: [] },
  papers: [{ arxivId: '2605.0001', title: 'T', abstract: 'A', fullReport: 'R' }],
  quickById: {},
  provider: 'anthropic',
  modelId: 'claude-haiku-4.5',
  password: 'pw',
};

describe('callCheckBriefing — non-fatal contract', () => {
  it('returns the parsed verdict on a successful JSON response', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ verdict: 'NO', justification: 'grounded' }),
    });
    const result = await callCheckBriefing(baseArgs);
    expect(result).toEqual({ verdict: 'NO', justification: 'grounded' });
  });

  it('returns null (does not throw) when a non-ok response has a non-JSON body', async () => {
    // Simulates a gateway 502/504 returning an HTML body — res.json() throws.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => {
        throw new SyntaxError('Unexpected token < in JSON at position 0');
      },
    });
    await expect(callCheckBriefing(baseArgs)).resolves.toBeNull();
  });

  it('returns null (does not throw) when an OK response has a non-JSON body', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('not json');
      },
    });
    await expect(callCheckBriefing(baseArgs)).resolves.toBeNull();
  });

  it('returns null on a non-ok response with a valid JSON error body', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: 'check failed' }),
    });
    await expect(callCheckBriefing(baseArgs)).resolves.toBeNull();
  });
});

describe('callCheckBriefing — failure reasons and corpus', () => {
  it('reports why a check did not run', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: 'check failed' }),
    });
    const onFailure = vi.fn();
    await expect(callCheckBriefing({ ...baseArgs, onFailure })).resolves.toBeNull();
    expect(onFailure).toHaveBeenCalledWith('HTTP 500: check failed');
  });

  it('treats a network error as a check that did not run, not a failed briefing', async () => {
    vi.spyOn(global, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    const onFailure = vi.fn();
    await expect(callCheckBriefing({ ...baseArgs, onFailure })).resolves.toBeNull();
    expect(onFailure).toHaveBeenCalledWith('network error: fetch failed');
  });

  it('rethrows an abort instead of reporting it', async () => {
    const controller = new AbortController();
    controller.abort();
    vi.spyOn(global, 'fetch').mockRejectedValue(
      Object.assign(new Error('aborted'), { name: 'AbortError' })
    );
    await expect(callCheckBriefing({ ...baseArgs, signal: controller.signal })).rejects.toThrow(
      'aborted'
    );
  });

  it("sends the writer's paper fields and no quick summaries", async () => {
    const spy = vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ verdict: 'NO' }),
    });
    await callCheckBriefing({
      ...baseArgs,
      papers: [
        {
          arxivId: '2605.0001',
          title: 'T',
          abstract: 'A',
          score: 7.5,
          scoringJustification: 'J',
          fullReport: 'R',
          engagement: { starred: true, dismissed: false },
        },
      ],
    });
    const sent = JSON.parse(spy.mock.calls[0][1].body).papers[0];
    expect(sent).toEqual({
      arxivId: '2605.0001',
      title: 'T',
      abstract: 'A',
      score: 7.5,
      scoringJustification: 'J',
      fullReport: 'R',
      engagement: { starred: true, dismissed: false },
    });
  });
});

describe('callSynthesize — retries', () => {
  const synthArgs = {
    profile: 'my profile',
    papers: [{ arxivId: '2605.0001', title: 'T' }],
    provider: 'anthropic',
    modelId: 'claude-sonnet-5',
    password: 'pw',
  };

  const okResponse = (briefing) => ({
    ok: true,
    status: 200,
    json: async () => ({ briefing }),
  });

  const noStructuredResponse = () => ({
    ok: false,
    status: 502,
    json: async () => ({
      error: 'model did not return structured output',
      code: 'UNUSABLE_REPLY',
    }),
  });

  it('retries once when the route reports missing structured output', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(noStructuredResponse())
      .mockResolvedValueOnce(okResponse({ executiveSummary: 'second try' }));

    const result = await callSynthesize(synthArgs);
    expect(result.briefing.executiveSummary).toBe('second try');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry more than once — a second miss surfaces as an error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(noStructuredResponse())
      .mockResolvedValueOnce(noStructuredResponse());

    await expect(callSynthesize(synthArgs)).rejects.toThrow(
      'model did not return structured output'
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an exhausted quota', { status: 429, code: 'QUOTA_EXHAUSTED' }],
    ['a reply cut off at the output limit', { status: 502, code: 'OUTPUT_TRUNCATED' }],
  ])('does not repeat %s', async (_label, { status, code }) => {
    const fetchMock = vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status,
      json: async () => ({ code, provider: 'google', details: 'the provider says why' }),
    });
    await expect(callSynthesize(synthArgs)).rejects.toThrow('the provider says why');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns the parsed briefing on first success without extra calls', async () => {
    const fetchMock = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(okResponse({ executiveSummary: 'first try' }));

    const result = await callSynthesize(synthArgs);
    expect(result.briefing.executiveSummary).toBe('first try');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('generateQuickSummaries — retry, barrier, and failure surfacing (P1-7)', () => {
  const twoPapers = [
    { arxivId: '2605.0001', title: 'A', fullReport: 'Report A' },
    { arxivId: '2605.0002', title: 'B', fullReport: 'Report B' },
  ];

  it('retries a failed quick summary once and keeps the batch result', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Per-paper: first call 500s, retry succeeds.
    const attemptsByPaper = new Map();
    vi.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
      const body = JSON.parse(options.body);
      const id = body.paper.arxivId;
      const attempt = (attemptsByPaper.get(id) ?? 0) + 1;
      attemptsByPaper.set(id, attempt);
      if (attempt === 1) {
        return { ok: false, status: 500, json: async () => ({ error: 'transient blip' }) };
      }
      return { ok: true, status: 200, json: async () => ({ quickSummary: `summary-${id}` }) };
    });

    const addStatus = vi.fn();
    const quickById = await generateQuickSummaries({
      papers: twoPapers,
      provider: 'google',
      modelId: 'gemini-3.1-pro',
      password: 'pw',
      concurrency: 2,
      abortSignal: null,
      addStatus,
    });

    // The old behavior had no retry: both summaries were silently lost.
    expect(quickById).toEqual({
      '2605.0001': 'summary-2605.0001',
      '2605.0002': 'summary-2605.0002',
    });
    // Nothing failed after the retry, so no warning is emitted.
    expect(addStatus).not.toHaveBeenCalled();
  });

  it('does not retry a safety refusal, and records it via onRefusal', async () => {
    // The generic failure path above retries once. A refusal must not take
    // that path: the same classifier gets the same prompt and returns the
    // same no, billing input tokens for nothing.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let callCount = 0;
    vi.spyOn(global, 'fetch').mockImplementation(async () => {
      callCount += 1;
      return {
        ok: false,
        status: 422,
        json: async () => ({
          code: 'CONTENT_REFUSAL',
          error: 'google declined this request (safety)',
          provider: 'google',
          model: 'gemini-3.6-flash',
          category: 'safety',
          raw: 'SAFETY',
        }),
      };
    });

    const addStatus = vi.fn();
    const onRefusal = vi.fn();
    const quickById = await generateQuickSummaries({
      papers: twoPapers,
      provider: 'google',
      modelId: 'gemini-3.6-flash',
      password: 'pw',
      concurrency: 2,
      abortSignal: null,
      addStatus,
      onRefusal,
    });

    // Exactly one call per paper — no retry amplification.
    expect(callCount).toBe(twoPapers.length);
    expect(onRefusal).toHaveBeenCalledTimes(twoPapers.length);
    expect(onRefusal.mock.calls[0][0]).toMatchObject({
      stage: 'quickSummary',
      provider: 'google',
      category: 'safety',
    });
    // Still non-fatal: the briefing proceeds with a reduced corpus.
    expect(quickById).toEqual({});
    expect(addStatus).toHaveBeenCalledWith(expect.stringContaining('quick summaries failed'));
  });

  it('surfaces an "N/M quick summaries failed" status when retries are exhausted', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: 'route exploded' }),
    });

    const addStatus = vi.fn();
    const quickById = await generateQuickSummaries({
      papers: twoPapers,
      provider: 'google',
      modelId: 'gemini-3.1-pro',
      password: 'pw',
      concurrency: 2,
      abortSignal: null,
      addStatus,
    });

    expect(quickById).toEqual({});
    // 2 attempts per paper (initial + one retry), never more.
    expect(global.fetch).toHaveBeenCalledTimes(4);
    expect(addStatus).toHaveBeenCalledWith(expect.stringMatching(/2\/2 quick summaries failed/));
  });

  it('a 429 pauses the shared per-provider barrier, for longer than a short Retry-After', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const barrier = getLLMBarrier('google');
    const rateLimitedSpy = vi.spyOn(barrier, 'rateLimited');

    let calls = 0;
    vi.spyOn(global, 'fetch').mockImplementation(async () => {
      calls += 1;
      if (calls === 1) {
        return {
          ok: false,
          status: 429,
          json: async () => ({ provider: 'google', retryAfterMs: 25 }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ quickSummary: 'ok-after-429' }) };
    });

    const addStatus = vi.fn();
    vi.useFakeTimers();
    const summaries = generateQuickSummaries({
      papers: [twoPapers[0]],
      provider: 'google',
      modelId: 'gemini-3.1-pro',
      password: 'pw',
      concurrency: 1,
      abortSignal: null,
      addStatus,
    });
    await vi.advanceTimersByTimeAsync(5000);
    const quickById = await summaries;

    // Barrier signaled so sibling pipeline workers pause too, then the
    // retry after the pause succeeds.
    expect(rateLimitedSpy).toHaveBeenCalledWith({ retryAfterMs: 5000 });
    expect(quickById).toEqual({ '2605.0001': 'ok-after-429' });
    expect(addStatus).not.toHaveBeenCalled();
  });

  it('skips papers without a fullReport and reports failures against the attempted count', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: 'boom' }),
    });

    const addStatus = vi.fn();
    await generateQuickSummaries({
      papers: [...twoPapers, { arxivId: '2605.0003', title: 'C', fullReport: '' }],
      provider: 'google',
      modelId: 'gemini-3.1-pro',
      password: 'pw',
      concurrency: 2,
      abortSignal: null,
      addStatus,
    });

    // Denominator is papers WITH reports (2), not all papers (3).
    expect(addStatus).toHaveBeenCalledWith(expect.stringMatching(/2\/2 quick summaries failed/));
  });
});

describe('runBriefingGeneration — dry-run mockTester path', () => {
  const makeMockTester = () =>
    new MockAPITester({
      abortControllerRef: { current: null },
      pauseRef: { current: false },
      waitForResume: async () => {},
    });

  const makeSetters = () => ({
    setSynthesizing: vi.fn(),
    setSynthesisError: vi.fn(),
    setBriefingCheckResult: vi.fn(),
    setBriefingStage: vi.fn(),
  });

  const finalRanking = [
    {
      arxivId: '2605.0001',
      title: 'Paper One',
      abstract: 'Abstract one',
      score: 8,
      deepAnalysis: { summary: 'Deep summary one' },
    },
    {
      arxivId: '2605.0002',
      title: 'Paper Two',
      abstract: 'Abstract two',
      score: 6,
      deepAnalysis: { summary: 'Deep summary two' },
    },
  ];

  it('generates and saves a fully mocked briefing without any fetch calls', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const fetchSpy = vi.spyOn(global, 'fetch');
    const setters = makeSetters();
    const saveBriefing = vi.fn();

    await runBriefingGeneration({
      results: { finalRanking },
      briefingModel: 'gemini-3.1-pro',
      profile: { content: 'profile' },
      password: 'pw',
      saveBriefing,
      generationMetadata: { briefingModel: 'gemini-3.1-pro' },
      mockTester: makeMockTester(),
      ...setters,
    });

    // (a) Fully offline: not a single route was fetched, and no error was
    // swallowed into the synthesis-error slot (only the initial null reset).
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setters.setSynthesisError).toHaveBeenCalledTimes(1);
    expect(setters.setSynthesisError).toHaveBeenCalledWith(null);

    // (b) A briefing was saved through the normal path, and it passes the
    // real schema + citation validator against the input paper ids.
    expect(saveBriefing).toHaveBeenCalledTimes(1);
    const [, briefing, metadata, extras] = saveBriefing.mock.calls[0];
    const inputIds = finalRanking.map((p) => p.arxivId);
    expect(validateBriefing(briefing, inputIds)).toEqual({ ok: true, errors: [] });
    expect(briefing.papers.map((p) => p.arxivId).sort()).toEqual([...inputIds].sort());
    for (const theme of briefing.themes) {
      for (const id of theme.paperIds) {
        expect(inputIds).toContain(id);
      }
    }

    // (c) Quick summaries populated per paper, mentioning the real titles.
    expect(Object.keys(extras.quickSummariesById).sort()).toEqual([...inputIds].sort());
    expect(extras.quickSummariesById['2605.0001']).toContain('Paper One');

    // The mock hallucination check's passing verdict persists with the
    // briefing metadata, exactly like a real check result would.
    expect(metadata.hallucinationCheck).toMatchObject({ verdict: 'NO', retried: false });
    expect(setters.setBriefingCheckResult).toHaveBeenLastCalledWith(
      expect.objectContaining({ verdict: 'NO' })
    );
  });

  it('stamps the briefing with the LOCAL calendar day (localDateStr), not the UTC day', async () => {
    // In UTC+ timezones `new Date().toISOString().slice(0, 10)` is yesterday
    // until UTC catches up — mislabeling "Today" in the sidebar and breaking
    // the arxivId|briefingDate pairing in suggestPrompt. The saved date must
    // match lib/dates.js localDateStr() exactly.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const setters = makeSetters();
    const saveBriefing = vi.fn();

    await runBriefingGeneration({
      results: { finalRanking },
      briefingModel: 'gemini-3.1-pro',
      profile: { content: 'profile' },
      password: 'pw',
      saveBriefing,
      mockTester: makeMockTester(),
      ...setters,
    });

    expect(saveBriefing).toHaveBeenCalledTimes(1);
    expect(saveBriefing.mock.calls[0][0]).toBe(localDateStr());
  });

  it('generateQuickSummaries with mockTester makes no fetch calls and skips report-less papers', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const fetchSpy = vi.spyOn(global, 'fetch');
    const quickById = await generateQuickSummaries({
      papers: [
        { arxivId: '2605.0001', title: 'With Report', fullReport: 'R' },
        { arxivId: '2605.0002', title: 'Without Report', fullReport: '' },
      ],
      provider: 'anthropic',
      modelId: 'claude-haiku-4.5',
      password: 'pw',
      concurrency: 5,
      abortSignal: null,
      mockTester: makeMockTester(),
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(Object.keys(quickById)).toEqual(['2605.0001']);
    expect(quickById['2605.0001']).toContain('With Report');
  });
});

describe('runBriefingGeneration — abort handling', () => {
  it('re-throws the pipeline abort shape instead of recording a synthesis error', async () => {
    const fetchSpy = vi.spyOn(global, 'fetch');
    const setters = {
      setSynthesizing: vi.fn(),
      setSynthesisError: vi.fn(),
      setBriefingCheckResult: vi.fn(),
      setBriefingStage: vi.fn(),
    };
    const saveBriefing = vi.fn();

    await expect(
      runBriefingGeneration({
        results: {
          finalRanking: [{ arxivId: '2605.0001', title: 'T', abstract: 'A', score: 8 }],
        },
        briefingModel: 'gemini-3.1-pro',
        profile: { content: 'profile' },
        password: 'pw',
        saveBriefing,
        abortSignal: { aborted: true },
        ...setters,
      })
    ).rejects.toThrow('Operation aborted');

    // Abort is not a failure: no error recorded, nothing persisted, no LLM
    // routes called, and the synthesizing flag is cleared on the way out.
    expect(setters.setSynthesisError).toHaveBeenCalledTimes(1); // only the initial null reset
    expect(setters.setSynthesisError).toHaveBeenCalledWith(null);
    expect(saveBriefing).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setters.setSynthesizing).toHaveBeenLastCalledWith(false);
  });
});

// --- Live-path payload tests -------------------------------------------------
// These drive runBriefingGeneration WITHOUT a mockTester, with fetch routed by
// URL, so they pin exactly what the client posts to /api/analyze-pdf-quick,
// /api/synthesize, and /api/check-briefing.

function makeLiveSetters() {
  return {
    setSynthesizing: vi.fn(),
    setSynthesisError: vi.fn(),
    setBriefingCheckResult: vi.fn(),
    setBriefingStage: vi.fn(),
  };
}

// `placeholders`: how many of each draft's cards Aparture had to add.
function routeFetch({ checkResponses = null, placeholders = [] } = {}) {
  const bodies = { quick: [], synthesize: [], check: [] };
  const pendingChecks = checkResponses ? [...checkResponses] : null;
  vi.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    const body = JSON.parse(options.body);
    if (url === '/api/analyze-pdf-quick') {
      bodies.quick.push(body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ quickSummary: `quick summary of ${body.paper.arxivId}` }),
      };
    }
    if (url === '/api/synthesize') {
      bodies.synthesize.push(body);
      const ids = body.papers.map((p) => p.arxivId);
      const added = placeholders[bodies.synthesize.length - 1] ?? 0;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          briefing: {
            executiveSummary: `draft ${bodies.synthesize.length}`,
            themes: [{ title: 't', argument: 'a', paperIds: ids }],
            papers: body.papers.map((p, i) => ({
              arxivId: p.arxivId,
              title: p.title,
              score: 5,
              onelinePitch: i < added ? PLACEHOLDER_PITCH : 'pitch',
              whyMatters: 'why',
            })),
          },
        }),
      };
    }
    if (url === '/api/editor-questions') {
      bodies.questions = [...(bodies.questions ?? []), body];
      const first = body.papers[0]?.arxivId;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          questions: [
            { id: 'q1', text: 'Want more like this?', options: ['Yes', 'No'], evidence: [first] },
          ],
          dropped: [],
        }),
      };
    }
    if (url === '/api/check-briefing') {
      bodies.check.push(body);
      if (pendingChecks && pendingChecks.length > 0) return pendingChecks.shift();
      return { ok: true, status: 200, json: async () => ({ verdict: 'NO', justification: 'ok' }) };
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  return bodies;
}

const liveRanking = [
  {
    arxivId: '2605.0001',
    title: 'Paper One',
    authors: ['A. Author', 'B. Author'],
    abstract: 'Abstract one',
    score: 8,
    deepAnalysis: { summary: 'Deep summary one' },
  },
  {
    arxivId: '2605.0002',
    title: 'Paper Two',
    authors: ['C. Author'],
    abstract: 'Abstract two',
    score: 6,
    deepAnalysis: { summary: 'Deep summary two' },
  },
];

async function runLive({ checkResponses, placeholders, ...overrides } = {}) {
  const bodies = routeFetch({ checkResponses, placeholders });
  const saveBriefing = vi.fn();
  await runBriefingGeneration({
    results: { finalRanking: liveRanking },
    briefingModel: 'gemini-3.6-flash',
    quickSummaryModel: 'gemini-3.6-flash',
    profile: { content: 'profile' },
    password: 'pw',
    saveBriefing,
    ...makeLiveSetters(),
    ...overrides,
  });
  return { bodies, saveBriefing };
}

describe('runBriefingGeneration — paper comments reach the synthesizer (P0-1)', () => {
  it('puts paper-comment text into papers[i].engagement.comments', async () => {
    const { bodies } = await runLive({
      feedbackEvents: [
        { id: 's1', type: 'star', arxivId: '2605.0001', timestamp: 1 },
        {
          id: 'c1',
          type: 'paper-comment',
          arxivId: '2605.0001',
          text: 'This is the key paper today — lead the briefing with it.',
          timestamp: 2,
        },
        {
          id: 'c2',
          type: 'paper-comment',
          arxivId: '2605.0001',
          text: 'Compare to SBI.',
          timestamp: 3,
        },
        // Whitespace-only text is not a comment.
        { id: 'c3', type: 'paper-comment', arxivId: '2605.0002', text: '   ', timestamp: 4 },
      ],
    });

    expect(bodies.synthesize).toHaveLength(1);
    const byId = Object.fromEntries(bodies.synthesize[0].papers.map((p) => [p.arxivId, p]));
    // Pre-fix the client read `e.comment` (never set), so `comments` was
    // always absent and only {starred, dismissed} reached the prompt.
    expect(byId['2605.0001'].engagement).toEqual({
      starred: true,
      dismissed: false,
      comments: ['This is the key paper today — lead the briefing with it.', 'Compare to SBI.'],
    });
    expect(byId['2605.0002'].engagement).toEqual({ starred: false, dismissed: false });
  });
});

describe('runBriefingGeneration — the Gate 3 note reaches the briefing writer (P1-7)', () => {
  const today = localDateStr();
  const note = (id, text, extra = {}) => ({
    id,
    type: 'general-comment',
    origin: 'pre-briefing',
    text,
    briefingDate: today,
    timestamp: Number(id.replace(/\D/g, '')) || 1,
    ...extra,
  });

  it("collectReaderNotes keeps only this run's pre-briefing notes, oldest first", () => {
    const events = [
      note('n2', 'More methodology depth.'),
      note('n1', 'Lead with the diffusion-models cluster.'),
      note('n3', 'From yesterday.', { briefingDate: '2000-01-01' }),
      note('n4', 'Said during a dry run.', { testMode: true }),
      { id: 'g5', type: 'general-comment', text: 'A plain general comment.', briefingDate: today },
      note('n6', '   '),
    ];
    expect(collectReaderNotes(events, { briefingDate: today })).toEqual([
      'Lead with the diffusion-models cluster.',
      'More methodology depth.',
    ]);
    expect(collectReaderNotes(events, { briefingDate: today, testMode: true })).toContain(
      'Said during a dry run.'
    );
  });

  it('posts readerNotes with the synthesis request (and omits the field when there are none)', async () => {
    const { bodies } = await runLive({
      feedbackEvents: [note('n1', 'Lead with the diffusion-models cluster.')],
    });
    expect(bodies.synthesize[0].readerNotes).toEqual(['Lead with the diffusion-models cluster.']);

    vi.restoreAllMocks();
    const { bodies: plain } = await runLive({ feedbackEvents: [] });
    expect(plain.synthesize[0]).not.toHaveProperty('readerNotes');
  });
});

describe('runBriefingGeneration — quick summaries and authors (P1-8)', () => {
  it('keeps quick summaries out of the synthesis payload (the writer grounds in full reports)', async () => {
    const { bodies } = await runLive();
    expect(bodies.quick).toHaveLength(2);
    for (const p of bodies.synthesize[0].papers) expect(p).not.toHaveProperty('quickSummary');
  });

  it("fills the quick-summary request's authors (the {{authors}} slot was always empty)", async () => {
    const { bodies } = await runLive();
    const byId = Object.fromEntries(bodies.quick.map((b) => [b.paper.arxivId, b.paper]));
    expect(byId['2605.0001'].authors).toEqual(['A. Author', 'B. Author']);
    expect(byId['2605.0002'].authors).toEqual(['C. Author']);
  });

  it('formatAuthorsForPrompt trims, tolerates strings, and cuts large collaborations', () => {
    expect(formatAuthorsForPrompt([' A ', '', 'B'])).toEqual(['A', 'B']);
    expect(formatAuthorsForPrompt('Single Author')).toEqual(['Single Author']);
    expect(formatAuthorsForPrompt(undefined)).toEqual([]);
    const big = Array.from({ length: 57 }, (_, i) => `Author ${i}`);
    const out = formatAuthorsForPrompt(big);
    expect(out).toHaveLength(11);
    expect(out[10]).toBe('et al. (57 authors)');
  });
});

describe('runBriefingGeneration — test-run feedback never shapes a real briefing (P0-2)', () => {
  const testEvents = [
    { id: 't1', type: 'star', arxivId: '2605.0001', timestamp: 1, testMode: true },
    {
      id: 't2',
      type: 'paper-comment',
      arxivId: '2605.0001',
      text: 'said during a dry run',
      timestamp: 2,
      testMode: true,
    },
    { id: 'r1', type: 'dismiss', arxivId: '2605.0002', timestamp: 3 },
  ];

  it('drops testMode engagement on a live run', async () => {
    const { bodies } = await runLive({ feedbackEvents: testEvents });
    const byId = Object.fromEntries(bodies.synthesize[0].papers.map((p) => [p.arxivId, p]));
    expect(byId['2605.0001'].engagement).toBeUndefined();
    expect(byId['2605.0002'].engagement).toEqual({ starred: false, dismissed: true });
  });

  it('keeps it for a mock (dry-run) generation, so the mock flow mirrors the UI', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tester = new MockAPITester({
      abortControllerRef: { current: null },
      pauseRef: { current: false },
      waitForResume: async () => {},
    });
    tester.sleepWithAbortCheck = async () => {};
    const synthSpy = vi.spyOn(tester, 'mockSynthesize');
    await runBriefingGeneration({
      results: { finalRanking: liveRanking, fromDryRun: true },
      briefingModel: 'gemini-3.6-flash',
      profile: { content: 'profile' },
      password: 'pw',
      feedbackEvents: testEvents,
      saveBriefing: vi.fn(),
      mockTester: tester,
      ...makeLiveSetters(),
    });
    const papers = synthSpy.mock.calls[0][0];
    expect(papers.find((p) => p.arxivId === '2605.0001').engagement).toEqual({
      starred: true,
      dismissed: false,
      comments: ['said during a dry run'],
    });
  });
});

describe('runBriefingGeneration — a claims check that does not run is reported (B7)', () => {
  const failed = { ok: false, status: 502, json: async () => ({ error: 'upstream timeout' }) };

  it('retries once, then warns and records why the briefing is unaudited', async () => {
    const addStatus = vi.fn();
    const { bodies, saveBriefing } = await runLive({
      checkResponses: [failed, failed],
      addStatus,
      generationMetadata: { briefingModel: 'gemini-3.6-flash' },
    });
    expect(bodies.check).toHaveLength(2);
    expect(addStatus).toHaveBeenCalledWith(
      expect.stringContaining('Claims check did not run (HTTP 502: upstream timeout)')
    );
    // saveBriefing(date, briefing, generationMetadata, extras)
    const metadata = saveBriefing.mock.calls[0][2];
    expect(metadata.hallucinationCheck).toBeNull();
    expect(metadata.hallucinationCheckError).toBe('HTTP 502: upstream timeout');
  });

  it('keeps quiet when the second attempt succeeds', async () => {
    const addStatus = vi.fn();
    const { bodies } = await runLive({ checkResponses: [failed], addStatus });
    expect(bodies.check).toHaveLength(2);
    expect(addStatus).not.toHaveBeenCalledWith(expect.stringContaining('did not run'));
  });
});

describe('runBriefingGeneration — the second draft after a flagged claim', () => {
  const claim = (n, severity = 'unsupported') => ({
    excerpt: `excerpt ${n}`,
    paperArxivId: '2605.0001',
    severity,
    concern: `concern ${n}`,
  });
  const audit = (verdict, ...flaggedClaims) => ({
    ok: true,
    status: 200,
    json: async () => ({ verdict, justification: 'j', flaggedClaims }),
  });
  const run = async (checkResponses, overrides = {}) => {
    const addStatus = vi.fn();
    const { bodies, saveBriefing } = await runLive({
      checkResponses,
      addStatus,
      generationMetadata: {},
      ...overrides,
    });
    const [, briefing, metadata] = saveBriefing.mock.calls[0];
    return { bodies, addStatus, draft: briefing.executiveSummary, metadata };
  };

  it('tells the writer each flagged claim and shows it the first draft', async () => {
    const { bodies, draft, metadata } = await run([audit('YES', claim(1), claim(2)), audit('NO')]);
    expect(bodies.synthesize).toHaveLength(2);
    const { retryHint } = bodies.synthesize[1];
    expect(retryHint).toContain('- "excerpt 1" (2605.0001, unsupported): concern 1');
    expect(retryHint).toContain('- "excerpt 2" (2605.0001, unsupported): concern 2');
    expect(retryHint).toContain('"executiveSummary": "draft 1"');
    expect(draft).toBe('draft 2');
    expect(metadata.hallucinationCheck).toMatchObject({ verdict: 'NO', retried: true });
  });

  it.each([
    ['more unsupported claims', [claim(1)], ['YES', claim(1), claim(2)]],
    ['a worse verdict', [claim(1, 'uncertain')], ['YES', claim(1)]],
  ])('keeps the first draft when the second has %s', async (_label, flags, second) => {
    const first = audit(flags[0].severity === 'uncertain' ? 'MAYBE' : 'YES', ...flags);
    const { bodies, draft, metadata, addStatus } = await run([first, audit(...second)], {
      briefingRetryOnMaybe: true,
    });
    expect(draft).toBe('draft 1');
    expect(metadata.hallucinationCheck).toMatchObject({ flaggedClaims: flags, retried: false });
    const { retryNote } = metadata.hallucinationCheck;
    expect(retryNote).toMatch(/second draft did worse/);
    expect(addStatus).toHaveBeenCalledWith(retryNote);
    expect([bodies.synthesize.length, bodies.check.length]).toEqual([2, 2]);
  });

  it.each([
    ['keeps the first draft when the second lost a card', [0, 1], [audit('NO')], 'draft 1'],
    [
      'takes the second draft when it wrote the missing card',
      [1, 0],
      [audit('YES', claim(1), claim(2))],
      'draft 2',
    ],
  ])('%s, whatever the audit says', async (_label, placeholders, second, expected) => {
    const { bodies, draft } = await run([audit('YES', claim(1)), ...second], { placeholders });
    expect(draft).toBe(expected);
    const asksForCard = /no real card for these papers: 2605\.0001\./;
    if (placeholders[0]) expect(bodies.synthesize[1].retryHint).toMatch(asksForCard);
    else expect(bodies.synthesize[1].retryHint).not.toMatch(asksForCard);
  });

  it('keeps the checked first draft when the second cannot be checked', async () => {
    const failed = { ok: false, status: 502, json: async () => ({ error: 'upstream timeout' }) };
    const { draft, metadata } = await run([audit('YES', claim(1)), failed, failed]);
    expect(draft).toBe('draft 1');
    expect(metadata.hallucinationCheck.verdict).toBe('YES');
    expect(metadata.hallucinationCheck.retryNote).toContain('could not be checked');
    expect(metadata).not.toHaveProperty('hallucinationCheckError');
  });

  it('does not ask for a second draft when no claim was listed', async () => {
    const { bodies } = await run([audit('MAYBE')], { briefingRetryOnMaybe: true });
    expect(bodies.synthesize).toHaveLength(1);
  });
});

describe('runBriefingGeneration — how much of each paper was read', () => {
  it('goes to the writer and to the checker', async () => {
    const [read, other] = liveRanking;
    const finalRanking = [
      read,
      { ...other, deepAnalysis: { summary: 'From text.', source: 'text' } },
      { ...other, arxivId: '2605.0003', deepAnalysis: null },
    ];
    const { bodies } = await runLive({ results: { finalRanking } });
    const expected = ['full PDF', 'text only', 'abstract only'];
    expect(bodies.synthesize[0].papers.map((p) => p.readStatus)).toEqual(expected);
    expect(bodies.check[0].papers.map((p) => p.readStatus)).toEqual(expected);
  });
});

describe("runBriefingGeneration — the editor's questions are saved with the briefing", () => {
  it('asks once, with the briefing papers, and saves the questions', async () => {
    const { bodies, saveBriefing } = await runLive();
    expect(bodies.questions).toHaveLength(1);
    expect(bodies.questions[0].papers.map((p) => p.arxivId)).toEqual(['2605.0001', '2605.0002']);
    const extras = saveBriefing.mock.calls[0][3];
    expect(extras.editorQuestions).toEqual([
      { id: 'q1', text: 'Want more like this?', options: ['Yes', 'No'], evidence: ['2605.0001'] },
    ]);
  });

  it('skips the call when the setting is off', async () => {
    const { bodies, saveBriefing } = await runLive({ editorQuestionsEnabled: false });
    expect(bodies.questions).toBeUndefined();
    expect(saveBriefing.mock.calls[0][3]).not.toHaveProperty('editorQuestions');
  });
});

describe('runBriefingGeneration — what the editor is told and what is stored', () => {
  it('sends every answer of the last 90 days, however much feedback came later', async () => {
    const DAY = 24 * 60 * 60 * 1000;
    const answer = (question, daysAgo) => ({
      id: question,
      type: 'answer',
      question,
      answer: 'Yes',
      timestamp: Date.now() - daysAgo * DAY,
    });
    const stars = Array.from({ length: 45 }, (_, i) => ({
      id: `s${i}`,
      type: 'star',
      arxivId: `2605.1${i}`,
      timestamp: Date.now() - DAY,
    }));
    const { bodies } = await runLive({
      feedbackEvents: [answer('Too old?', 91), answer('Still known?', 89), ...stars],
    });
    const sent = bodies.questions[0].feedbackEvents;
    expect(sent.filter((e) => e.type === 'answer').map((e) => e.question)).toEqual([
      'Still known?',
    ]);
    expect(sent.filter((e) => e.type === 'star')).toHaveLength(40);
  });

  it('keeps no copy of the reports in browser storage', async () => {
    const setItem = vi.fn();
    vi.stubGlobal('window', { localStorage: { setItem } });
    await runLive();
    vi.unstubAllGlobals();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('says that failed quick summaries leave the briefing itself alone', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: 'bad request' }),
    });
    const addStatus = vi.fn();
    await generateQuickSummaries({
      papers: [{ arxivId: '2605.0001', title: 'One', fullReport: 'text' }],
      provider: 'google',
      modelId: 'gemini-3.6-flash',
      password: 'pw',
      addStatus,
    });
    expect(addStatus).toHaveBeenCalledWith(
      expect.stringMatching(/^Warning: 1\/1 quick summaries failed\. The briefing is written from/)
    );
  });
});
