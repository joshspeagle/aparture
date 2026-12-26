// What fetchPapers asks the harvester for, and what it reports when a run
// brings nothing new.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createAnalysisPipeline } from '../../../lib/analyzer/pipeline.js';
import { useAnalyzerStore, initialState } from '../../../stores/analyzerStore.js';

vi.mock('../../../lib/arxiv/ingest.js', () => ({ harvest: vi.fn() }));

import { harvest } from '../../../lib/arxiv/ingest.js';
import { shiftIsoDate } from '../../../lib/arxiv/window.js';

const paper = (id, announced) => ({
  id,
  title: id,
  abstract: '',
  authors: [],
  published: shiftIsoDate(announced, -1),
  announced,
  categories: ['cs.AI'],
  fetchedCategory: 'cs.AI',
});

function setup({ seenPapersIndex, seenPapersReady = true, papers, coverage, config = {} }) {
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
      seenPapersReady,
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
      start: '2026-12-18',
      latest: null,
      through: '2026-12-23',
    });
  });
});

describe('pipeline.fetchPapers — a run that starts while the seen-papers index loads', () => {
  // The run could not ask for the days since the earlier briefings. If it moved
  // the covered date, no later run would ask for them either.
  it('has no covered date, even when the index is ready before the papers arrive', async () => {
    const coverage = { from: '2026-12-22', newest: '2026-12-22', through: '2026-12-22' };
    const papers = [paper('a', '2026-12-22')];
    const pipeline = setup({ seenPapersIndex: {}, seenPapersReady: false, papers, coverage });
    harvest.mockImplementation(async () => {
      state().setReactContext({ ...state().reactContext, seenPapersReady: true });
      return { papers, coverage, modeUsed: 'auto-oai', perPrefix: [], fillups: [] };
    });
    await pipeline.startProcessing();
    expect(state().results.coverage).toEqual({
      from: '2026-12-22',
      to: '2026-12-22',
      start: '2026-12-22',
      latest: null,
      through: null,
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
  const announced = [paper('a', '2026-12-21'), paper('b', '2026-12-22')];
  const announcedThrough = { from: '2026-12-21', newest: '2026-12-22', through: '2026-12-22' };

  const scoreZero = (papers) =>
    papers.map((_, i) => ({
      paperIndex: i + 1,
      score: 0,
      justification: 'Outside the profile.',
    }));

  async function runWith(
    reply,
    {
      categoriesToScore = ['YES', 'MAYBE'],
      isDryRun = false,
      useQuickFilter = true,
      filterBatchSize = 10,
      papers = announced,
      coverage = announcedThrough,
    } = {}
  ) {
    const pipeline = setup({
      seenPapersIndex: { _coveredThrough: '2026-12-18' },
      papers,
      coverage,
      config: { useQuickFilter, filterBatchSize, categoriesToScore, filterConcurrency: 1 },
    });
    const recordCovered = vi.fn();
    const { setReactContext, reactContext } = state();
    setReactContext({ ...reactContext, recordCovered });
    if (typeof reply === 'function') {
      global.fetch = vi.fn(async (_url, { body }) => reply(JSON.parse(body).papers));
    } else if (reply) {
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
    const scores = scoreZero(announced);
    const recordCovered = await runWith({ scores }, { useQuickFilter: false });
    expect(recordCovered).toHaveBeenCalledOnce();
    expect(state().processing.errors).toEqual([expect.stringMatching(/scored above 0/)]);
  });

  // An error message alone is no reason to pay for these days again. What the
  // failed papers mean for the date is settled where they fail.
  it('moves the covered date although the model declined one paper', async () => {
    const papers = [...announced, paper('declined', '2026-12-21')];
    const recordCovered = await runWith(
      (batch) =>
        batch.some((p) => p.id === 'declined')
          ? {
              ok: false,
              status: 422,
              headers: new Map(),
              json: async () => ({ code: 'CONTENT_REFUSAL', provider: 'anthropic', error: 'no' }),
            }
          : { ok: true, status: 200, json: async () => ({ scores: scoreZero(batch) }) },
      { useQuickFilter: false, papers }
    );
    expect(state().processing.errors.length).toBeGreaterThan(1);
    expect(recordCovered).toHaveBeenCalledOnce();
    // No model judged the declined paper, so it is not marked as seen.
    expect(recordCovered.mock.calls[0]).toEqual([
      '2026-12-22',
      [expect.objectContaining({ id: 'a' })],
    ]);
  });

  it('marks no older paper as seen that the filter did not reach', async () => {
    const papers = [paper('friday', '2026-12-18'), paper('fill-up', '2026-12-01')];
    const recordCovered = await runWith(
      (batch) => {
        if (!batch.some((p) => p.id === 'friday')) {
          const json = async () => ({ code: 'QUOTA_EXHAUSTED', provider: 'google', error: 'no' });
          return { ok: false, status: 429, headers: new Map(), json };
        }
        const verdicts = [{ paperIndex: 1, verdict: 'NO' }];
        return {
          ok: true,
          status: 200,
          json: async () => ({ verdicts, scores: scoreZero(batch) }),
        };
      },
      {
        papers,
        filterBatchSize: 1,
        categoriesToScore: ['YES', 'MAYBE', 'NO'],
        coverage: { from: '2026-12-18', latest: '2026-12-18', through: '2026-12-18' },
      }
    );
    expect(state().processing.errors.join()).toContain('Filtering stopped after 1 of 2 papers');
    expect(recordCovered).toHaveBeenCalledExactlyOnceWith('2026-12-18', []);
  });

  it('marks what it judged when one paper has to come back', async () => {
    const papers = [paper('back', '2026-12-17'), ...announced];
    const recordCovered = await runWith(
      (batch) =>
        batch.some((p) => p.id === 'back')
          ? {
              ok: false,
              status: 500,
              headers: new Map(),
              json: async () => ({ error: 'internal' }),
            }
          : { ok: true, status: 200, json: async () => ({ scores: scoreZero(batch) }) },
      {
        papers,
        useQuickFilter: false,
        coverage: { from: '2026-12-17', latest: '2026-12-22', through: '2026-12-22' },
      }
    );
    expect(recordCovered).toHaveBeenCalledExactlyOnceWith('2026-12-17', [
      expect.objectContaining({ id: 'a' }),
    ]);
  });

  it('does not mark an older paper that passed the filter and got no score', async () => {
    const papers = [paper('b', '2026-12-22'), paper('fill-up', '2026-12-01')];
    const recordCovered = await runWith(
      (batch) =>
        batch.some((p) => p.id === 'fill-up') && global.fetch.mock.calls.length > 1
          ? {
              ok: false,
              status: 500,
              headers: new Map(),
              json: async () => ({ error: 'internal' }),
            }
          : {
              ok: true,
              status: 200,
              json: async () => ({
                verdicts: batch.map((_, i) => ({ paperIndex: i + 1, verdict: 'YES' })),
                scores: scoreZero(batch),
              }),
            },
      { papers }
    );
    expect(recordCovered).toHaveBeenCalledExactlyOnceWith('2026-12-22', []);
  });

  it('marks what the filter turned down before it stopped', async () => {
    const recordCovered = await runWith(
      (batch) =>
        batch.some((p) => p.id === 'b')
          ? {
              ok: false,
              status: 429,
              headers: new Map(),
              json: async () => ({ code: 'QUOTA_EXHAUSTED', provider: 'google', error: 'no' }),
            }
          : {
              ok: true,
              status: 200,
              json: async () => ({ verdicts: [{ paperIndex: 1, verdict: 'NO' }] }),
            },
      { filterBatchSize: 1 }
    );
    expect(recordCovered).toHaveBeenCalledExactlyOnceWith('2026-12-22', [
      expect.objectContaining({ id: 'a' }),
    ]);
    expect(state().processing.errors).toEqual([expect.stringMatching(/Filtering stopped after 1/)]);
  });

  it.each([null, '2026-12-22'])(
    'marks what the filter turned down when a delayed paper has to come back (latest %s)',
    async (latest) => {
      const delayed = { ...paper('b', '2026-12-22'), published: '2026-12-18' };
      const recordCovered = await runWith(
        (batch) =>
          batch.some((p) => p.id === 'b')
            ? {
                ok: false,
                status: 429,
                headers: new Map(),
                json: async () => ({ code: 'QUOTA_EXHAUSTED', provider: 'google', error: 'no' }),
              }
            : {
                ok: true,
                status: 200,
                json: async () => ({ verdicts: [{ paperIndex: 1, verdict: 'NO' }] }),
              },
        {
          filterBatchSize: 1,
          papers: [announced[0], delayed],
          coverage: { from: '2026-12-18', latest, through: '2026-12-22' },
        }
      );
      expect(recordCovered).toHaveBeenCalledExactlyOnceWith('2026-12-21', [
        expect.objectContaining({ id: 'a' }),
      ]);
    }
  );

  it('continues from Friday when papers were only edited since', async () => {
    const papers = [paper('thursday', '2026-12-17'), paper('friday', '2026-12-18')];
    const recordCovered = await runWith(['NO', 'NO'], {
      papers,
      coverage: { from: '2026-12-17', latest: '2026-12-18', through: '2026-12-19' },
    });
    expect(recordCovered).toHaveBeenCalledExactlyOnceWith('2026-12-18', [
      expect.objectContaining({ id: 'thursday' }),
    ]);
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
