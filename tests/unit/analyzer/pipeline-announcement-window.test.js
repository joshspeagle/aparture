// What fetchPapers asks the harvester for, and what it reports when a run
// brings nothing new.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createAnalysisPipeline } from '../../../lib/analyzer/pipeline.js';
import { useAnalyzerStore, initialState } from '../../../stores/analyzerStore.js';

vi.mock('../../../lib/arxiv/ingest.js', () => ({ harvest: vi.fn() }));

import { harvest } from '../../../lib/arxiv/ingest.js';

const paper = (id, announced) => ({
  id,
  title: id,
  abstract: '',
  authors: [],
  published: '2026-12-17',
  announced,
  categories: ['cs.AI'],
  fetchedCategory: 'cs.AI',
});

function setup({ seenPapersIndex, papers, coverage, config = {} }) {
  useAnalyzerStore.setState(initialState());
  useAnalyzerStore.setState({
    reactContext: {
      profile: { content: 'p' },
      config: {
        selectedCategories: ['cs.AI'],
        daysBack: 2,
        useQuickFilter: false,
        maxRetries: 0,
        ...config,
      },
      feedback: { events: [] },
      seenPapersIndex,
      seenPapersReady: true,
    },
    password: 'pw',
  });
  useAnalyzerStore.getState().setResults({
    allPapers: [{ id: 'previous' }],
    finalRanking: [{ id: 'previous' }],
  });
  harvest.mockResolvedValue({ papers, coverage, modeUsed: 'auto-oai', perPrefix: [], fillups: [] });
  global.fetch = vi.fn(async () => ({ ok: false, status: 400, json: async () => ({}) }));
  return createAnalysisPipeline({
    abortControllerRef: { current: null },
    pauseRef: { current: false },
    mockAPITesterRef: { current: null },
  });
}

const state = () => useAnalyzerStore.getState();

beforeEach(() => harvest.mockReset());

describe('pipeline.fetchPapers — announcement window', () => {
  const covered = { _coveredThrough: '2026-12-18' };
  const run = { papers: [paper('new', '2026-12-21')], coverage: { from: '2026-12-18' } };

  it('continues from the covered announcement', async () => {
    await setup({ seenPapersIndex: covered, ...run }).startProcessing();
    expect(harvest.mock.calls[0][0]).toMatchObject({ since: '2026-12-18', targetDaysBack: 2 });
  });

  it('asks for one announcement when the reader wants the newest alone', async () => {
    const pipeline = setup({ seenPapersIndex: covered, ...run });
    await pipeline.startProcessing(false, false, { latestOnly: true });
    expect(harvest.mock.calls[0][0]).toMatchObject({ since: null, targetDaysBack: 1 });
  });

  it('names a category whose list arXiv cut', async () => {
    const pipeline = setup({ seenPapersIndex: covered, ...run });
    harvest.mockResolvedValue({
      ...run,
      modeUsed: 'auto-atom',
      perPrefix: [],
      fillups: [],
      truncated: ['cs.AI'],
    });
    await pipeline.startProcessing();
    expect(JSON.stringify(state().processing.errors)).toContain(
      'Some papers in cs.AI may be missing'
    );
  });

  it('screens the newest announcement alone in a dry run', async () => {
    await setup({ seenPapersIndex: covered, ...run }).startProcessing(true, false);
    expect(harvest.mock.calls[0][0]).toMatchObject({ since: null, targetDaysBack: 1 });
  });

  it('does not repeat caught-up papers for a reader who keeps duplicates', async () => {
    const papers = [paper('seen-18', '2026-12-18'), paper('seen-21', '2026-12-21')];
    const pipeline = setup({
      seenPapersIndex: { ...covered, 'seen-18': '2026-12-18', 'seen-21': '2026-12-21' },
      config: { removeDuplicates: false },
      papers: [...papers, paper('new', '2026-12-18')],
      coverage: { from: '2026-12-18', newest: '2026-12-21', through: '2026-12-21' },
    });
    await pipeline.startProcessing();
    expect(state().results.allPapers.map((p) => p.id)).toEqual(['seen-21', 'new']);
  });

  it('records the announcement dates of the kept papers', async () => {
    const papers = [
      paper('seen', '2026-12-18'),
      paper('a', '2026-12-21'),
      paper('b', '2026-12-22'),
      paper('fill-up', '2026-12-10'),
    ];
    const pipeline = setup({
      seenPapersIndex: { ...covered, seen: '2026-12-18' },
      papers,
      coverage: { from: '2026-12-18', through: '2026-12-23' },
    });
    // Every paper is judged, so nothing holds the covered date back.
    global.fetch = vi.fn(async (_url, { body }) => ({
      ok: true,
      status: 200,
      json: async () => ({
        scores: JSON.parse(body).papers.map((_, i) => ({
          paperIndex: i + 1,
          score: 0,
          justification: 'not relevant',
        })),
      }),
    }));
    await pipeline.startProcessing();
    expect(state().results.coverage).toEqual({
      from: '2026-12-21',
      to: '2026-12-22',
      through: '2026-12-23',
    });
  });
});

describe('pipeline.fetchPapers — nothing new', () => {
  it.each([
    [
      'only earlier papers',
      [paper('seen', '2026-12-18')],
      /beyond those in your earlier briefings \(1 found\)/,
    ],
    [
      'no papers since the last briefing',
      [],
      /announced no papers in your categories since Dec 18/,
    ],
  ])('keeps the previous results and says why: %s', async (_label, papers, message) => {
    const pipeline = setup({
      seenPapersIndex: { _coveredThrough: '2026-12-18', seen: '2026-12-18' },
      papers,
      coverage: { from: '2026-12-18', through: '2026-12-18' },
    });
    await pipeline.startProcessing();
    expect(state().processing.errors).toHaveLength(1);
    expect(state().processing.errors[0]).toMatch(message);
    expect(state().results.finalRanking).toEqual([{ id: 'previous' }]);
    expect(state().processing.isRunning).toBe(false);
  });

  it('points to the categories when a first run finds nothing', async () => {
    await setup({ seenPapersIndex: {}, papers: [], coverage: {} }).startProcessing();
    expect(state().processing.errors[0]).toMatch(/Check the category list/);
  });
});

describe('pipeline — a run that finds nothing relevant', () => {
  const papers = [paper('a', '2026-12-21'), paper('b', '2026-12-22')];
  const coverage = { from: '2026-12-21', newest: '2026-12-22', through: '2026-12-22' };

  async function runWith(
    reply,
    { categoriesToScore = ['YES', 'MAYBE'], isDryRun = false, useQuickFilter = true } = {}
  ) {
    const pipeline = setup({
      seenPapersIndex: { _coveredThrough: '2026-12-18' },
      papers,
      coverage,
      config: { useQuickFilter, batchSize: 10, categoriesToScore },
    });
    const recordCovered = vi.fn();
    const { setReactContext, reactContext } = state();
    setReactContext({ ...reactContext, recordCovered });
    if (reply) {
      const data = Array.isArray(reply)
        ? { verdicts: reply.map((verdict, i) => ({ paperIndex: i + 1, verdict })) }
        : reply;
      global.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => data }));
    }
    await pipeline.startProcessing(isDryRun);
    return recordCovered;
  }

  it('moves the covered date, so the next run does not screen these days again', async () => {
    const recordCovered = await runWith(['NO', 'NO']);
    // The newest announcement's paper stays unseen.
    expect(recordCovered).toHaveBeenCalledExactlyOnceWith('2026-12-22', [
      expect.objectContaining({ id: 'a' }),
    ]);
    expect(state().processing.errors[0]).toMatch(
      /passed the initial filter.*continues from Dec 22/
    );
  });

  it('moves the covered date when every score is 0', async () => {
    const scores = papers.map((_, i) => ({
      paperIndex: i + 1,
      score: 0,
      justification: 'Outside the profile.',
    }));
    const recordCovered = await runWith({ scores }, { useQuickFilter: false });
    expect(recordCovered).toHaveBeenCalledOnce();
    expect(state().processing.errors).toEqual([expect.stringMatching(/scored above 0/)]);
  });

  it('leaves the date alone when a paper got no verdict', async () => {
    expect(await runWith(['NO'])).not.toHaveBeenCalled();
  });

  it('leaves the date alone when the calls failed', async () => {
    expect(await runWith(null, { categoriesToScore: ['YES'] })).not.toHaveBeenCalled();
    expect(state().processing.errors.at(-1)).toMatch(/could be scored successfully/);
  });

  it('leaves the date alone in a dry run', async () => {
    const recordCovered = await runWith(null, { categoriesToScore: [], isDryRun: true });
    expect(recordCovered).not.toHaveBeenCalled();
    expect(state().processing.errors.at(-1)).toMatch(/passed the initial filter/);
  });
});
