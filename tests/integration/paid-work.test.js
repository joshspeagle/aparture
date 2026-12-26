// What a run does with paid work when model calls fail. The pipeline and the
// API routes are the real ones. The provider's HTTP reply is the only mock, and
// setTimeout runs on a simulated clock so that the retry waits take no time.

import { setImmediate } from 'node:timers';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createAnalysisPipeline } from '../../lib/analyzer/pipeline.js';
import { useAnalyzerStore, initialState } from '../../stores/analyzerStore.js';
import { DEFAULT_CONFIG } from '../../hooks/useAnalyzerPersistence.js';
import { _resetLLMBarriers } from '../../lib/analyzer/rateLimit.js';
import { papersFromBriefing } from '../../lib/seenPapers/papersFromBriefing.js';

vi.mock('../../lib/arxiv/ingest.js', () => ({ harvest: vi.fn() }));
vi.mock('../../lib/llm/providerPost.js', () => ({ providerPost: vi.fn() }));

import { harvest } from '../../lib/arxiv/ingest.js';
import { providerPost } from '../../lib/llm/providerPost.js';

const ANNOUNCED = '2026-12-22';
const THROUGH = '2026-12-23';
const makePapers = (count) =>
  Array.from({ length: count }, (_, i) => ({
    id: `2612.${String(i + 1).padStart(5, '0')}`,
    title: `Paper ${i + 1}.`,
    abstract: 'An abstract.',
    authors: [],
    published: '2026-12-21',
    announced: ANNOUNCED,
    pdfUrl: 'https://arxiv.org/pdf/x',
  }));

// The paper numbers in a prompt, from the titles above.
const papersIn = (prompt) => [...prompt.matchAll(/Paper (\d+)\.(?!\w)/g)].map((m) => Number(m[1]));

const ok = (value) => ({
  status: 200,
  body: {
    candidates: [
      {
        finishReason: 'STOP',
        content: { parts: [{ text: typeof value === 'string' ? value : JSON.stringify(value) }] },
      },
    ],
  },
});
const rows = (prompt, row) =>
  papersIn(prompt).map((number, i) => ({ paperIndex: i + 1, ...row(number) }));
const pdfAnalysis = {
  summary: 'A summary.',
  keyFindings: 'Findings.',
  methodology: 'Methods.',
  limitations: 'None stated.',
  relevanceAssessment: 'Relevant.',
  updatedScore: 8,
  keyFigure: null,
  keyFigureReason: null,
};

// A provider that answers every stage well. Tests replace single stages.
const answers = {
  filter: (prompt) =>
    ok({
      verdicts: rows(prompt, () => ({ verdict: 'YES', summary: 's', justification: 'j' })),
    }),
  score: (prompt) =>
    ok({ scores: rows(prompt, () => ({ score: 7, justification: 'a long enough reason' })) }),
  pdf: () => ok(pdfAnalysis),
  quick: () => ok('A quick summary.'),
  synthesize: () => {
    const papers = useAnalyzerStore.getState().results.finalRanking;
    const ids = papers.map((p) => p.id);
    return ok({
      executiveSummary: 'e',
      themes: [{ title: 't', argument: 'a', paperIds: ids }],
      papers: ids.map((arxivId) => ({
        arxivId,
        title: 't',
        score: 8,
        onelinePitch: 'p',
        whyMatters: 'w',
        figures: [],
      })),
      debates: [],
      longitudinal: [],
      proactiveQuestions: [],
    });
  },
  check: () => ok({ verdict: 'NO', justification: 'grounded', flaggedClaims: [] }),
};

const STAGE_OF_ROUTE = {
  'quick-filter': 'filter',
  'score-abstracts': 'score',
  'analyze-pdf': 'pdf',
  'analyze-pdf-quick': 'quick',
  synthesize: 'synthesize',
  'check-briefing': 'check',
};

const dailyQuota = {
  status: 429,
  body: {
    error: {
      message: 'You exceeded your current quota.',
      details: [
        {
          '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
          violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }],
        },
        { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '41s' },
      ],
    },
  },
};
const serverError = { status: 500, body: { error: { message: 'internal' } } };

const cutOff = {
  status: 200,
  body: { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{' }] } }] },
};
// The time limit of a call runs out.
const noReply = Symbol('no reply');

const FAKED = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'];

/**
 * Runs the pipeline over `count` papers. `provider` overrides stages of
 * `answers`; each gets (prompt, call number within the stage, seconds since the
 * run began) and returns {status, body} or noReply.
 */
async function runPipeline(count, provider = {}, config = {}) {
  harvest.mockResolvedValue({
    papers: makePapers(count),
    coverage: { from: '2026-12-21', through: THROUGH },
    modeUsed: 'auto-oai',
    perPrefix: [],
    fillups: [],
  });
  const saved = [];
  useAnalyzerStore.setState(initialState());
  useAnalyzerStore.setState({
    password: 'pw',
    reactContext: {
      profile: { content: 'profile', notes: [] },
      feedback: { events: [] },
      seenPapersReady: true,
      saveBriefing: async (date, briefing, generationMetadata, extras) => {
        saved.push({ date, briefing, generationMetadata, ...extras });
      },
      config: {
        ...DEFAULT_CONFIG,
        selectedCategories: ['cs.AI'],
        pauseAfterFilter: false,
        pauseBeforeDeepAnalysis: false,
        pauseBeforeBriefing: false,
        enableScorePostProcessing: false,
        editorQuestions: false,
        maxDeepAnalysis: 3,
        ...config,
      },
    },
  });

  vi.useFakeTimers({ toFake: FAKED, now: new Date('2026-12-23T12:00:00Z') });
  const startedAt = Date.now();
  const calls = [];
  const billed = { tokensIn: 0, tokensOut: 0 };
  let stage;
  let limit;
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => (limit = new AbortController()).signal);
  providerPost.mockImplementation(async (_url, { body }) => {
    const prompt = JSON.parse(body).contents[0].parts[0].text;
    const mine = stage;
    const seconds = (Date.now() - startedAt) / 1000;
    calls.push({ stage: mine, papers: papersIn(prompt), seconds });
    const nth = calls.filter((c) => c.stage === mine).length;
    const reply = (provider[mine] ?? answers[mine])(prompt, nth, seconds) ?? answers[mine](prompt);
    if (reply === noReply) {
      limit.abort();
      throw limit.signal.reason;
    }
    if (reply.status !== 200) {
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }
    const usageMetadata = { promptTokenCount: 1000 + calls.length, candidatesTokenCount: 10 };
    billed.tokensIn += usageMetadata.promptTokenCount;
    billed.tokensOut += usageMetadata.candidatesTokenCount;
    return new Response(JSON.stringify({ ...reply.body, usageMetadata }));
  });
  // One route at a time, so that `stage` names the route behind each call.
  let queue = Promise.resolve();
  let running = 0;
  global.fetch = vi.fn((url, { body }) => {
    running += 1;
    const answer = queue.then(async () => {
      const route = url.replace('/api/', '');
      stage = STAGE_OF_ROUTE[route];
      const { default: handler } = await import(`../../pages/api/${route}.js`);
      let status = 200;
      let json;
      const res = {
        status: (code) => ((status = code), res),
        json: (value) => ((json = value), res),
      };
      const requestBody = { ...JSON.parse(body), _testPdfBase64: 'JVBERi0=' };
      await handler({ method: 'POST', headers: {}, body: requestBody }, res);
      return { ok: status < 400, status, json: async () => json };
    });
    queue = answer.catch(() => {}).finally(() => (running -= 1));
    return answer;
  });

  const pipeline = createAnalysisPipeline({
    abortControllerRef: { current: null },
    pauseRef: { current: false },
    mockAPITesterRef: { current: null },
  });
  let done = false;
  const run = pipeline.startProcessing().finally(() => (done = true));
  while (!done) {
    for (let i = 0; i < 20 && !done; i++) await new Promise((r) => setImmediate(r));
    // Routes read prompt files in real time, so the clock waits for them.
    if (!done && running === 0 && vi.getTimerCount() > 0) await vi.advanceTimersToNextTimerAsync();
  }
  await run;
  const minutes = (Date.now() - startedAt) / 60_000;
  vi.useRealTimers();

  const state = useAnalyzerStore.getState();
  return {
    calls,
    minutes,
    billed,
    recorded: Object.values(state.costTracking.byStage).flat(),
    saved,
    state,
    errors: state.processing.errors.join('\n'),
    log: state.processing.statusLog.join('\n'),
    of: (name) => calls.filter((c) => c.stage === name),
  };
}

const idOf = (number) => `2612.${String(number).padStart(5, '0')}`;
const seenIds = (entry) => papersFromBriefing(entry).map((p) => p.id);

beforeEach(() => {
  vi.stubEnv('ACCESS_PASSWORD', 'pw');
  vi.stubEnv('GOOGLE_AI_API_KEY', 'k');
  for (const method of ['log', 'warn', 'error']) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
  _resetLLMBarriers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a run without failures', () => {
  it('scores, reads and briefs every paper, with one call for each batch', async () => {
    const { of, saved, errors } = await runPipeline(9);
    expect(errors).toBe('');
    expect([of('filter').length, of('score').length, of('pdf').length]).toEqual([3, 3, 3]);
    expect(seenIds(saved[0])).toHaveLength(9);
    expect(saved[0].generationMetadata.coverage.through).toBe(THROUGH);
  });
});

describe('the recorded token usage', () => {
  const refused = { status: 200, body: { promptFeedback: { blockReason: 'SAFETY' } } };
  const unusable = ok('not JSON');
  const onFirst = (reply) => (_prompt, nth) => (nth === 1 ? reply : null);

  it('covers every billed call, of failed replies too', async () => {
    const { of, billed, recorded, saved } = await runPipeline(
      30,
      {
        filter: onFirst(ok({ verdicts: [] })), // invalid, then corrected
        // Refused by the scoring model, refused again by the fallback, split up.
        score: (_prompt, nth) => (nth <= 2 ? refused : nth === 5 ? serverError : null),
        pdf: (_prompt, nth) => ({ 1: cutOff, 2: ok({}), 3: ok({}) })[nth], // 2 and 3 fail validation
        quick: onFirst(cutOff),
        synthesize: (_prompt, nth) => (nth === 1 ? ok({}) : nth === 2 ? refused : null),
        check: onFirst(unusable),
      },
      { refusalPolicy: 'fallback', refusalFallbackModel: 'gemini-2.5-pro' }
    );
    expect(of('synthesize')).toHaveLength(2);
    expect(saved).toHaveLength(0);
    const sum = (field) => recorded.reduce((total, call) => total + call[field], 0);
    expect({ tokensIn: sum('tokensIn'), tokensOut: sum('tokensOut') }).toEqual(billed);
    expect(new Set(recorded.map((call) => call.model))).toContain('gemini-2.5-pro');
  });

  it('covers the claims check', async () => {
    const { of, billed, recorded, saved } = await runPipeline(3, {
      check: (_prompt, nth) => (nth === 1 ? unusable : ok({ verdict: 'PERHAPS' })),
    });
    expect(saved).toHaveLength(1);
    expect(of('check').length).toBeGreaterThan(1);
    expect(recorded.reduce((total, call) => total + call.tokensIn, 0)).toBe(billed.tokensIn);
  });
});

describe('Final Shortlist below Papers to Analyze', () => {
  it('says how many of the analyzed papers the briefing leaves out', async () => {
    const { log, saved } = await runPipeline(9, {}, { maxDeepAnalysis: 8, finalOutputCount: 3 });
    expect(saved[0].briefing.papers).toHaveLength(3);
    expect(log).toMatch(/Final Shortlist keeps 3 of 8 analyzed papers for the briefing/);
  });
});

describe('an exhausted quota stops the stage', () => {
  it('sends nothing on when the quota is gone from the start', async () => {
    const { of, saved, errors, log, state } = await runPipeline(250, { filter: () => dailyQuota });
    expect(of('filter').length).toBeLessThanOrEqual(3);
    expect(of('score')).toHaveLength(0);
    expect(saved).toHaveLength(0);
    expect(state.processing.errors).toHaveLength(1);
    expect(errors).toMatch(/Filtering stopped after 0 of 250 papers/);
    expect(errors).toMatch(/You exceeded your current quota/);
    expect(log).not.toMatch(/84\/84 batches succeeded/);
  });

  it('stops after three batches when a 429 does not say which quota it is', async () => {
    const vague = { status: 429, body: { error: { message: 'You exceeded your current quota.' } } };
    const { of, errors, minutes } = await runPipeline(250, { filter: () => vague });
    // The third failed batch stops the stage. The two other workers may have
    // begun another batch by then. Each batch makes five calls at most.
    expect(of('filter').length).toBeLessThanOrEqual((3 + 2) * 5);
    expect(of('score')).toHaveLength(0);
    expect(minutes).toBeLessThan(5);
    expect(errors).toMatch(/You exceeded your current quota/);
  });

  it('keeps the screened papers, and brings the others back on the next run', async () => {
    const { of, saved, errors } = await runPipeline(30, {
      filter: (_prompt, nth) => (nth > 4 ? dailyQuota : null),
    });
    expect(of('score').flatMap((c) => c.papers)).toHaveLength(12);
    expect(errors).toMatch(/after 12 of 30 papers. The other 18 were not screened/);
    expect(seenIds(saved[0])).toHaveLength(12);
    // The next run continues from this date, so it has to reach back to them.
    expect(saved[0].generationMetadata.coverage.through).toBe(ANNOUNCED);
  });

  it.each([
    ['without a Retry-After', []],
    [
      'with a Retry-After of 0 s',
      [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '0s' }],
    ],
  ])('waits out a per-minute limit %s and screens everything', async (_label, details) => {
    const limited = { status: 429, body: { error: { message: 'slow down', details } } };
    const { of, saved, errors } = await runPipeline(30, {
      filter: (_prompt, _nth, seconds) => (seconds < 50 ? limited : null),
    });
    expect(errors).toBe('');
    expect(seenIds(saved[0])).toHaveLength(30);
    expect(of('score')).toHaveLength(10);
  });

  it('keeps the PDF reads so far, and briefs the other papers from their abstracts', async () => {
    const { of, saved, errors } = await runPipeline(
      9,
      { pdf: (_prompt, nth) => (nth > 1 ? dailyQuota : null) },
      { maxDeepAnalysis: 8, pdfAnalysisConcurrency: 1 }
    );
    expect(of('pdf')).toHaveLength(2);
    expect(errors).toMatch(/PDF analysis stopped after 1 of 8 papers/);
    expect(saved[0].briefing.papers).toHaveLength(8);
  });
});

describe('calls that get no reply in time', () => {
  it.each(['filter', 'score', 'pdf', 'quick'])('stop the %s stage after three', async (stage) => {
    const { of, errors, log } = await runPipeline(
      60,
      { [stage]: () => noReply },
      { maxDeepAnalysis: 20, finalOutputCount: 20 }
    );
    // The other workers may have begun another call by the third failure.
    expect(of(stage).length).toBeLessThanOrEqual(3 + 4);
    expect(errors + log).toMatch(/no reply within 20 minutes/);
  });

  it('are not repeated for the papers of a batch, which return on the next run', async () => {
    const { of, saved, errors } = await runPipeline(9, {
      score: (prompt) => (papersIn(prompt).includes(5) ? noReply : null),
    });
    expect(of('score')).toHaveLength(3);
    expect(errors).toMatch(/returning on your next run: "Paper 4\.", "Paper 5\.", "Paper 6\."/);
    expect(seenIds(saved[0])).toHaveLength(6);
    expect(saved[0].generationMetadata.coverage.through).toBe(ANNOUNCED);
  });
});

describe('a filter batch that fails', () => {
  const firstBatchFails = (prompt) => (papersIn(prompt).includes(1) ? serverError : null);

  it('leaves its papers to scoring when MAYBE is not scored', async () => {
    const { of, saved } = await runPipeline(
      9,
      { filter: firstBatchFails },
      { categoriesToScore: ['YES'] }
    );
    expect(of('score').flatMap((c) => c.papers)).toHaveLength(9);
    expect(seenIds(saved[0])).toHaveLength(9);
    expect(saved[0].generationMetadata.coverage.through).toBe(THROUGH);
  });

  it('leaves its papers to scoring, which judges them with a 0 too', async () => {
    const { saved } = await runPipeline(9, {
      filter: firstBatchFails,
      score: (prompt) =>
        ok({
          scores: rows(prompt, (number) => ({
            score: number === 1 ? 0 : 7,
            justification: 'a long enough reason',
          })),
        }),
    });
    expect(seenIds(saved[0])).toHaveLength(9);
    expect(saved[0].generationMetadata.coverage.through).toBe(THROUGH);
  });

  it('is not reported as a scoring failure when every score is 0', async () => {
    const { errors } = await runPipeline(9, {
      filter: firstBatchFails,
      score: (prompt) =>
        ok({ scores: rows(prompt, () => ({ score: 0, justification: 'a long enough reason' })) }),
    });
    expect(errors).toMatch(/No papers scored above 0/);
    expect(errors).not.toMatch(/could be scored successfully/);
  });
});

describe('scoring keeps what it paid for', () => {
  it('a score of 0 beside a paper without a score does not read as a failed stage', async () => {
    const { errors, state } = await runPipeline(3, {
      score: (prompt) =>
        ok({
          scores: rows(prompt, (number) => ({
            score: 0,
            justification: number === 3 ? 'n/a' : 'a long enough reason',
          })),
        }),
    });
    expect(errors).toMatch(/"Paper 3\." was not scored: /);
    expect(errors).toMatch(/No papers scored above 0/);
    expect(errors).not.toMatch(/could be scored successfully/);
    expect(state.processing.statusLog.join()).toMatch(
      /0 scored, 2 not relevant \(0\.0\), 1 failed/
    );
  });

  const scoreExcept = (bad) => (prompt) =>
    ok({
      scores: rows(prompt, (number) => ({
        score: 7,
        justification: number === bad ? 'n/a' : 'a long enough reason',
      })),
    });

  it.each([
    ['row is always malformed', scoreExcept(5)],
    ['reply is always cut off', (prompt) => (papersIn(prompt).includes(5) ? cutOff : null)],
  ])('loses only the paper whose %s, and does not wait for it', async (_label, score) => {
    const { of, saved, state, errors } = await runPipeline(9, { score });
    const scored = state.results.scoredPapers.map((p) => p.id);
    expect(scored).toHaveLength(8);
    expect(scored).toEqual(expect.arrayContaining([idOf(4), idOf(6)]));
    expect(of('score').length).toBeLessThanOrEqual(3 + 4);
    expect(state.processing.errors).toHaveLength(1);
    expect(errors).toMatch(/"Paper 5\." was not scored: /);
    expect(seenIds(saved[0])).not.toContain(idOf(5));
    expect(seenIds(saved[0])).toHaveLength(8);
    expect(saved[0].generationMetadata.coverage.through).toBe(THROUGH);
  });

  it.each([
    ['fails', serverError],
    ['returns fewer rows', ok({ scores: [] })],
  ])('keeps the valid rows of a batch whose corrective call %s', async (_label, correction) => {
    const { of, state, errors } = await runPipeline(9, {
      score: (prompt) => {
        if (prompt.includes('RETRY NOTICE')) return correction;
        return papersIn(prompt).length > 1 ? scoreExcept(5)(prompt) : null;
      },
    });
    expect(errors).toBe('');
    expect(state.results.scoredPapers).toHaveLength(9);
    // Three batches, one correction, and Paper 5 on its own.
    expect(of('score')).toHaveLength(5);
  });

  it('asks again for a row the model left out, and never shifts the others', async () => {
    const { state, errors } = await runPipeline(9, {
      score: (prompt) => {
        const all = rows(prompt, (number) => ({
          score: number,
          justification: 'a long enough reason',
        }));
        return ok({ scores: all.length > 1 ? all.filter((r) => r.score !== 5) : all });
      },
    });
    expect(errors).toBe('');
    for (const paper of state.results.scoredPapers) {
      expect(idOf(paper.relevanceScore)).toBe(paper.id);
    }
    expect(state.results.scoredPapers).toHaveLength(9);
  });

  it('recovers the papers of a one-minute outage', async () => {
    const { saved, state, errors } = await runPipeline(60, {
      score: (_prompt, _nth, seconds) => (seconds < 60 ? serverError : null),
    });
    expect(errors).toBe('');
    expect(state.results.scoredPapers).toHaveLength(60);
    expect(seenIds(saved[0])).toHaveLength(60);
  });

  it('does not mark papers seen when an outage outlasts the retries', async () => {
    const { saved, errors } = await runPipeline(30, {
      score: (_prompt, nth) => (nth > 4 ? serverError : null),
    });
    expect(seenIds(saved[0])).toHaveLength(12);
    expect(saved[0].generationMetadata.coverage.through).toBe(ANNOUNCED);
    expect(errors).toMatch(/Scoring stopped after 12 of 30 papers/);
  });

  it('skips a refused paper without its batch', async () => {
    const { saved, state } = await runPipeline(9, {
      score: (prompt) =>
        papersIn(prompt).includes(5)
          ? { status: 200, body: { promptFeedback: { blockReason: 'SAFETY' } } }
          : null,
    });
    expect(state.results.scoredPapers).toHaveLength(8);
    expect(state.refusals).toEqual([
      expect.objectContaining({ stage: 'scoring', scope: 'Paper 5.' }),
    ]);
    expect(seenIds(saved[0])).not.toContain(idOf(5));
  });
});

it('papers scored 0 are not scored again when the filter is off', async () => {
  const score = (prompt) =>
    ok({
      scores: rows(prompt, (n) => ({
        score: n === 1 ? 7 : 0,
        justification: 'a long enough reason',
      })),
    });
  const { saved } = await runPipeline(6, { score }, { useQuickFilter: false });
  expect(seenIds(saved[0])).toHaveLength(6);
});

describe('a scoring reply that is not JSON', () => {
  const unreadableFor = (isBad) => ({
    score: (prompt) => (papersIn(prompt).some(isBad) ? ok('no JSON here') : null),
  });

  it('for one paper skips that paper, and does not hold the covered date back', async () => {
    const { saved, state, errors } = await runPipeline(
      9,
      unreadableFor((n) => n === 5)
    );
    expect(state.results.scoredPapers).toHaveLength(8);
    expect(errors).toMatch(/"Paper 5\." was not scored/);
    expect(saved[0].generationMetadata.coverage.through).toBe(THROUGH);
    expect(seenIds(saved[0])).not.toContain(idOf(5));
  });

  it('that a second try replaces leaves no error', async () => {
    // Paper 10 is a batch of its own, and its first two replies are unreadable.
    let bad = 2;
    const { state, errors } = await runPipeline(
      10,
      { score: (prompt) => (papersIn(prompt).includes(10) && bad-- > 0 ? ok('no JSON') : null) },
      { scoringBatchSize: 3 }
    );
    expect(state.results.scoredPapers).toHaveLength(10);
    expect(errors).toBe('');
  });

  it('for one paper after another brings them all back on the next run', async () => {
    const { saved, errors } = await runPipeline(
      30,
      unreadableFor((n) => n > 9)
    );
    expect(errors).toMatch(/Scoring stopped after 9 of 30 papers.*next run: "Paper 10\."/);
    expect(errors).not.toMatch(/was not scored/);
    expect(saved[0].generationMetadata.coverage.through).toBe(ANNOUNCED);
  });
});

describe('PDF reads are not repeated', () => {
  it('accepts a short field on the first read', async () => {
    const { of, state } = await runPipeline(1);
    expect(of('pdf')).toHaveLength(1);
    expect(state.results.finalRanking[0].deepAnalysis.limitations).toBe('None stated.');
  });

  it('asks once more when the reply is unusable, and then stops', async () => {
    const { of, errors } = await runPipeline(1, {
      pdf: () => ok({ ...pdfAnalysis, updatedScore: 80 }),
    });
    expect(of('pdf')).toHaveLength(2);
    expect(errors).toMatch(/Failed to analyze paper "Paper 1\."/);
  });
});

describe('synthesis', () => {
  it.each([
    ['a rate limit', { status: 429, body: { error: { message: 'slow down' } } }],
    ['a server error', serverError],
  ])('recovers from %s without repeating earlier work', async (_label, failure) => {
    const { of, saved, errors } = await runPipeline(3, {
      synthesize: (_prompt, nth) => (nth === 1 ? failure : null),
    });
    expect(errors).toBe('');
    expect(saved).toHaveLength(1);
    expect(of('synthesize')).toHaveLength(2);
    expect(of('quick')).toHaveLength(3);
  });

  it('does not suggest the same request again when the reply was cut off', async () => {
    const { of, errors } = await runPipeline(3, { synthesize: () => cutOff });
    expect(of('synthesize')).toHaveLength(1);
    expect(errors).toMatch(/model with a longer output limit.*or lower Final Shortlist/);
    expect(errors).not.toMatch(/to try again/);
  });

  it('says how to recover when it fails for good', async () => {
    const { saved, errors, state } = await runPipeline(3, { synthesize: () => serverError });
    expect(saved).toHaveLength(0);
    expect(errors).toMatch(/The briefing was not written.*Press Generate Briefing to try again/);
    expect(state.briefingUI.synthesisError).toMatch(/Press Generate Briefing/);
  });
});

describe('the shared rate-limit pause', () => {
  it('holds back a worker that is retrying for another reason', async () => {
    const { of } = await runPipeline(
      6,
      {
        filter: (_prompt, nth) => {
          if (nth === 1) return serverError; // batch 1 retries after about 1 s
          if (nth === 2) {
            return {
              status: 429,
              body: {
                error: {
                  details: [
                    { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '40s' },
                  ],
                },
              },
            };
          }
          return null;
        },
      },
      { filterConcurrency: 2 }
    );
    const times = of('filter').map((c) => c.seconds);
    expect(times).toHaveLength(4);
    expect(times.slice(2).every((t) => t >= 40)).toBe(true);
  });
});

describe('a batch route whose corrective call fails', () => {
  const justification = 'a long enough reason';
  const valid = {
    'quick-filter': { verdicts: { verdict: 'YES', summary: 's', justification } },
    'score-abstracts': { scores: { score: 7, justification } },
    'rescore-abstracts': {
      rescores: { adjustedScore: 7, adjustmentReason: justification, confidence: 'HIGH' },
    },
  };

  it.each(Object.keys(valid))(
    '/api/%s returns the valid rows of the first reply',
    async (route) => {
      const [[key, row]] = Object.entries(valid[route]);
      const first = ok({ [key]: [{ paperIndex: 1, ...row }, { paperIndex: 2 }] });
      for (const { status, body } of [first, serverError]) {
        providerPost.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
      }
      const { default: handler } = await import(`../../pages/api/${route}.js`);
      const res = { status: vi.fn(() => res), json: vi.fn() };
      const body = { papers: makePapers(2), scoringCriteria: 'p', password: 'pw' };
      await handler({ method: 'POST', headers: {}, body }, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json.mock.calls[0][0][key]).toEqual([{ paperIndex: 1, ...row }]);
    }
  );
});

describe('request size', () => {
  it.each([
    'synthesize',
    'check-briefing',
    'suggest-profile',
    'podcast-script',
    'generate-notebooklm',
    'send-to-notebook',
  ])('/api/%s accepts the request of a 100-paper briefing', async (route) => {
    const { config } = await import(`../../pages/api/${route}.js`);
    expect(parseInt(config.api.bodyParser.sizeLimit, 10)).toBeGreaterThanOrEqual(4);
  });
});
