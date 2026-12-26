// One run has one ID and one local date, from its start to its briefing, and
// reports a failure when it ends without a briefing.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createAnalysisPipeline } from '../../../lib/analyzer/pipeline.js';
import { _resetLLMBarriers } from '../../../lib/analyzer/rateLimit.js';
import { resultsStamp } from '../../../lib/analyzer/runInfo.js';
import { useAnalyzerStore, initialState } from '../../../stores/analyzerStore.js';
import { TEST_PAPERS } from '../../../utils/testUtils.js';

const store = () => useAnalyzerStore.getState();
const pdf = {
  summary: 'A summary.',
  keyFindings: 'k',
  methodology: 'm',
  limitations: 'l',
  relevanceAssessment: 'r',
  updatedScore: 8,
};
let bodies;
let saveBriefing;
let pipeline;
let pauseRef;

const respond = (status, body) => ({
  ok: status < 400,
  status,
  headers: { get: () => null },
  json: async () => body,
});
const answers = {
  // The first paper scores highest.
  '/api/score-abstracts': ({ papers }) => ({
    scores: papers.map((p, i) => ({
      paperIndex: i + 1,
      score: 9 - TEST_PAPERS.findIndex((t) => t.title === p.title),
      justification: `Reason for ${p.title}`,
    })),
  }),
  '/api/analyze-pdf': () => ({ analysis: pdf }),
  '/api/analyze-pdf-quick': () => ({ quickSummary: 'q' }),
  '/api/synthesize': ({ papers }) => ({
    briefing: {
      executiveSummary: 'e',
      themes: [],
      papers: papers.map((p) => ({ arxivId: p.arxivId, title: p.title, score: 8 })),
    },
  }),
  '/api/check-briefing': () => ({ verdict: 'NO', justification: '' }),
  '/api/editor-questions': () => ({ questions: [] }),
};

beforeEach(() => {
  _resetLLMBarriers();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28, 23, 58) });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  bodies = {};
  vi.stubGlobal('fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    (bodies[url] ??= []).push(body);
    return respond(200, answers[url](body));
  });
  saveBriefing = vi.fn(async () => 'id');
  useAnalyzerStore.setState(initialState());
  store().setReactContext({
    profile: { content: 'p' },
    config: {
      scoringModel: 'claude-haiku-4.5',
      pdfModel: 'claude-haiku-4.5',
      briefingModel: 'claude-haiku-4.5',
      useQuickFilter: false,
      pauseBeforeBriefing: true,
      maxDeepAnalysis: 2,
      finalOutputCount: 2,
      scoringBatchSize: 5,
      maxRetries: 0,
      categoriesToScore: ['YES', 'MAYBE'],
    },
    feedback: { events: [] },
    saveBriefing,
  });
  pauseRef = { current: false };
  pipeline = createAnalysisPipeline({
    abortControllerRef: { current: null },
    pauseRef,
    mockAPITesterRef: { current: null },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  useAnalyzerStore.setState(initialState());
});

const untilStage = (stage) =>
  vi.waitFor(() => expect(store().processing.stage).toBe(stage), { timeout: 5000 });
const note = (id, text) => ({
  id,
  type: 'general-comment',
  origin: 'pre-briefing',
  text,
  timestamp: Date.now(),
  ...resultsStamp(store().results),
});

describe('the identity of a run', () => {
  it('a run that ends after midnight keeps its date and its own Gate 3 note', async () => {
    let done = pipeline.runMinimalTest();
    await untilStage('pre-briefing-review');
    const firstRun = store().results.runId;
    const first = note('n1', 'Skip the lensing papers today');
    store().setReactContext({ feedback: { events: [first] } });
    vi.setSystemTime(new Date(2026, 11, 29, 0, 3));
    pauseRef.current = false;
    await done;
    expect(bodies['/api/synthesize'][0].readerNotes).toEqual(['Skip the lensing papers today']);
    expect(saveBriefing.mock.calls[0][0]).toBe('2026-12-28');
    expect(saveBriefing.mock.calls[0][3].runId).toBe(firstRun);

    // The next run on the date of that note gets its own notes alone.
    vi.setSystemTime(new Date(2026, 11, 28, 23, 59));
    done = pipeline.runMinimalTest();
    await untilStage('pre-briefing-review');
    store().setReactContext({
      feedback: { events: [first, note('n2', 'Lead with diffusion models')] },
    });
    pauseRef.current = false;
    await done;
    expect(bodies['/api/synthesize'][1].readerNotes).toEqual(['Lead with diffusion models']);
  });

  it('the results keep the settings and the PDF count of the run for the report', async () => {
    store().setReactContext({ config: { ...store().reactContext.config, finalOutputCount: 1 } });
    const done = pipeline.runMinimalTest();
    await untilStage('pre-briefing-review');
    pauseRef.current = false;
    await done;
    store().setReactContext({ config: { ...store().reactContext.config, pdfModel: 'other' } });
    expect(store().results.finalRanking).toHaveLength(1);
    expect(store().results.pdfReadCount).toBe(2);
    expect(store().results.runSettings.pdfModel).toBe('claude-haiku-4.5');
  });

  it("the editor's questions see the papers that were scored but left out", async () => {
    const done = pipeline.runMinimalTest();
    await untilStage('pre-briefing-review');
    pauseRef.current = false;
    await done;
    const [{ papers, nearMisses }] = bodies['/api/editor-questions'];
    expect(papers.map((p) => p.arxivId)).toEqual(TEST_PAPERS.slice(0, 2).map((p) => p.id));
    expect(nearMisses).toEqual(
      TEST_PAPERS.slice(2).map((p, i) => ({
        arxivId: p.id,
        title: p.title,
        score: 7 - i,
        pitch: `Reason for ${p.title}`,
      }))
    );
  });
});

describe('the Minimal API Test', () => {
  it('reports success once a briefing was written', async () => {
    const done = pipeline.runMinimalTest();
    await untilStage('pre-briefing-review');
    pauseRef.current = false;
    await done;
    expect(store().processing.statusLog.at(-1)).toMatch(/completed successfully/);
    expect(store().testState.lastMinimalTestTime).not.toBeNull();
  });

  it.each([
    ['every call fails', () => true],
    ['only the synthesis fails', (url) => url === '/api/synthesize'],
  ])('reports a failure when %s', async (_, fails) => {
    store().reactContext.config.pauseBeforeBriefing = false;
    vi.stubGlobal('fetch', async (url, init) =>
      fails(url)
        ? respond(401, { error: 'invalid x-api-key' })
        : respond(200, answers[url](JSON.parse(init.body)))
    );
    await pipeline.runMinimalTest();
    expect(store().processing.statusLog.at(-1)).toMatch(/Minimal test failed/);
    expect(store().processing.errors.length).toBeGreaterThan(0);
    expect(store().testState).toMatchObject({
      lastMinimalTestTime: null,
      minimalTestInProgress: false,
    });
  });
});
