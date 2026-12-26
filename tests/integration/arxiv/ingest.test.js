import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { harvest } from '../../../lib/arxiv/ingest.js';
import { buildHarvestWindow } from '../../../lib/arxiv/window.js';
import { ArxivThrottledError } from '../../../lib/arxiv/errors.js';
import { fetchAtom } from '../../../lib/arxiv/fetchAtom.js';
import { harvestOai } from '../../../lib/arxiv/harvestOai.js';
import { createArxivFetch } from '../../../lib/headless/runtime.js';

// No-op inter-request spacing so multi-request tests don't actually sleep the
// jittered 3000–5000 ms between consecutive arXiv calls. Tests that assert the
// spacing behavior inject their own spy instead.
const noSleep = () => Promise.resolve();

const examplePaper = (id, fetchedCategory) => ({
  id,
  title: `Paper ${id}`,
  abstract: 'abs',
  authors: ['A'],
  published: '2026-04-28T00:00:00Z',
  updated: '2026-04-28T00:00:00Z',
  categories: [fetchedCategory],
  pdfUrl: `https://export.arxiv.org/pdf/${id}.pdf`,
  fetchedCategory,
});

// A record as OAI-PMH reports it, with the date arXiv announced it.
const announcedPaper = (id, category, published, announced, extra = {}) => ({
  ...examplePaper(id, ''),
  categories: [category],
  published,
  updated: published,
  announced,
  revised: false,
  ...extra,
});

const baseWindow = {
  from: '2026-04-28',
  until: '2026-04-29',
  selectedSubcategories: ['cs.AI', 'cs.LG'],
  fillupSchedule: [],
  minPapersPerSubcategory: 0,
  mode: 'atom-only',
  windowSemantics: 'submitted-or-updated',
  cacheTtlMinutes: 0,
};

describe('ingest.harvest — atom-only mode', () => {
  it('calls fetchAtom once per selected subcategory and returns merged papers', async () => {
    const fetchAtomImpl = vi
      .fn()
      .mockResolvedValueOnce([examplePaper('2604.0001', 'cs.AI')])
      .mockResolvedValueOnce([examplePaper('2604.0002', 'cs.LG')]);

    const result = await harvest(baseWindow, {
      password: 'pw',
      abortSignal: { aborted: false },
      fetchAtomImpl,
      harvestOaiImpl: vi.fn(),
      sleepImpl: noSleep,
    });

    expect(fetchAtomImpl).toHaveBeenCalledTimes(2);
    expect(result.papers).toHaveLength(2);
    expect(result.modeUsed).toBe('atom-only');
  });

  it('dedupes papers cross-listed across selected subcategories', async () => {
    const shared = examplePaper('2604.SHARED', 'cs.AI');
    shared.categories = ['cs.AI', 'cs.LG'];
    const fetchAtomImpl = vi
      .fn()
      .mockResolvedValueOnce([shared])
      .mockResolvedValueOnce([{ ...shared, fetchedCategory: 'cs.LG' }]);

    const result = await harvest(baseWindow, {
      password: 'pw',
      abortSignal: { aborted: false },
      fetchAtomImpl,
      harvestOaiImpl: vi.fn(),
      sleepImpl: noSleep,
    });

    expect(result.papers).toHaveLength(1);
    expect(result.papers[0].id).toBe('2604.SHARED');
  });

  it('sorts papers by published descending', async () => {
    const a = { ...examplePaper('A', 'cs.AI'), published: '2026-04-25T00:00:00Z' };
    const b = { ...examplePaper('B', 'cs.AI'), published: '2026-04-29T00:00:00Z' };
    const fetchAtomImpl = vi.fn().mockResolvedValue([a, b]);

    const result = await harvest(
      { ...baseWindow, selectedSubcategories: ['cs.AI'] },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        fetchAtomImpl,
        harvestOaiImpl: vi.fn(),
      }
    );

    expect(result.papers.map((p) => p.id)).toEqual(['B', 'A']);
  });

  it('reports progress after each subcategory and awaits waitForResume between them', async () => {
    const fetchAtomImpl = vi
      .fn()
      .mockResolvedValueOnce([examplePaper('A', 'cs.AI')])
      .mockResolvedValueOnce([examplePaper('B', 'cs.LG')]);
    const progressCallback = vi.fn();
    const waitForResume = vi.fn().mockResolvedValue();

    await harvest(baseWindow, {
      password: 'pw',
      abortSignal: { aborted: false },
      fetchAtomImpl,
      harvestOaiImpl: vi.fn(),
      progressCallback,
      waitForResume,
      sleepImpl: noSleep,
    });

    // Two subcategories → two progress callbacks (1/2, 2/2) and two pause checks.
    expect(progressCallback.mock.calls).toEqual([
      [1, 2],
      [2, 2],
    ]);
    expect(waitForResume).toHaveBeenCalledTimes(2);
  });

  it('a Stop during the inter-request spacing ends the harvest before the next request', async () => {
    const controller = new AbortController();
    const fetchAtomImpl = vi.fn().mockResolvedValue([examplePaper('A', 'cs.AI')]);
    // A real 3–5 s spacing sleep; Stop lands 20 ms into it.
    const sleepImpl = vi.fn((ms) => new Promise((r) => setTimeout(r, ms)));
    setTimeout(() => controller.abort(), 20);

    const started = Date.now();
    await expect(
      harvest(baseWindow, {
        password: 'pw',
        abortSignal: controller.signal,
        fetchAtomImpl,
        harvestOaiImpl: vi.fn(),
        spacingMsImpl: () => 4000,
        sleepImpl,
      })
    ).rejects.toThrow('Operation aborted');

    expect(Date.now() - started).toBeLessThan(2_000);
    // Only the first subcategory was requested; the stopped run fired nothing after.
    expect(fetchAtomImpl).toHaveBeenCalledTimes(1);
  });

  it('does not return a completed harvest for a run stopped during its last request', async () => {
    const controller = new AbortController();
    const fetchAtomImpl = vi.fn(async () => {
      controller.abort();
      return [examplePaper('A', 'cs.AI')];
    });

    await expect(
      harvest(
        { ...baseWindow, selectedSubcategories: ['cs.AI'] },
        {
          password: 'pw',
          abortSignal: controller.signal,
          fetchAtomImpl,
          harvestOaiImpl: vi.fn(),
          sleepImpl: noSleep,
        }
      )
    ).rejects.toThrow('Operation aborted');
  });
});

describe('ingest.harvest — oai-only mode', () => {
  it('issues one harvestOai call per top-level prefix', async () => {
    const harvestOaiImpl = vi
      .fn()
      .mockResolvedValueOnce([
        { ...examplePaper('A', 'cs.AI'), categories: ['cs.AI', 'cs.LG'] },
        { ...examplePaper('B', 'cs.LG'), categories: ['cs.LG'] },
      ])
      .mockResolvedValueOnce([{ ...examplePaper('C', 'stat.ML'), categories: ['stat.ML'] }]);
    const fetchAtomImpl = vi.fn();

    const result = await harvest(
      {
        ...baseWindow,
        mode: 'oai-only',
        selectedSubcategories: ['cs.AI', 'cs.LG', 'stat.ML'],
      },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl,
        sleepImpl: noSleep,
      }
    );

    expect(harvestOaiImpl).toHaveBeenCalledTimes(2); // one for cs, one for stat
    expect(harvestOaiImpl.mock.calls[0][0]).toMatchObject({ set: 'cs' });
    expect(harvestOaiImpl.mock.calls[1][0]).toMatchObject({ set: 'stat' });
    expect(result.papers).toHaveLength(3);
    expect(fetchAtomImpl).not.toHaveBeenCalled();
  });

  it('filters records to selected subcategories and assigns fetchedCategory', async () => {
    const harvestOaiImpl = vi.fn().mockResolvedValueOnce([
      { ...examplePaper('A', ''), categories: ['cs.AI'] },
      { ...examplePaper('B', ''), categories: ['cs.OS'] }, // unselected
      { ...examplePaper('C', ''), categories: ['cs.LG', 'cs.AI'] },
    ]);

    const result = await harvest(
      {
        ...baseWindow,
        mode: 'oai-only',
        selectedSubcategories: ['cs.AI', 'cs.LG'],
      },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl: vi.fn(),
      }
    );

    expect(result.papers.map((p) => p.id).sort()).toEqual(['A', 'C']);
    const a = result.papers.find((p) => p.id === 'A');
    const c = result.papers.find((p) => p.id === 'C');
    expect(a.fetchedCategory).toBe('cs.AI');
    // 'C' has both cs.LG and cs.AI in its categories. Selected order is ['cs.AI', 'cs.LG'],
    // so cs.AI wins as the first-selected match.
    expect(c.fetchedCategory).toBe('cs.AI');
  });
});

describe('ingest.harvest — jittered inter-request spacing', () => {
  it('sleeps BETWEEN consecutive OAI prefix requests but not before the first', async () => {
    const harvestOaiImpl = vi
      .fn()
      .mockResolvedValueOnce([{ ...examplePaper('A', ''), categories: ['cs.AI'] }])
      .mockResolvedValueOnce([{ ...examplePaper('B', ''), categories: ['stat.ML'] }]);
    const spacingMsImpl = vi.fn(() => 4242);
    const sleepImpl = vi.fn().mockResolvedValue();

    await harvest(
      {
        ...baseWindow,
        mode: 'oai-only',
        selectedSubcategories: ['cs.AI', 'stat.ML'],
      },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl: vi.fn(),
        spacingMsImpl,
        sleepImpl,
      }
    );

    // Two prefix requests (cs, stat) → exactly one spacing sleep between them
    // (none before the first request).
    expect(harvestOaiImpl).toHaveBeenCalledTimes(2);
    expect(sleepImpl).toHaveBeenCalledTimes(1);
    expect(sleepImpl).toHaveBeenCalledWith(4242);
  });

  it('does not sleep when only a single OAI prefix request is made', async () => {
    const harvestOaiImpl = vi
      .fn()
      .mockResolvedValueOnce([{ ...examplePaper('A', ''), categories: ['cs.AI'] }]);
    const sleepImpl = vi.fn().mockResolvedValue();

    await harvest(
      { ...baseWindow, mode: 'oai-only', selectedSubcategories: ['cs.AI'] },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl: vi.fn(),
        sleepImpl,
      }
    );

    expect(sleepImpl).not.toHaveBeenCalled();
  });

  it('sleeps BETWEEN consecutive fill-up requests (and across the broad→fill-up boundary) but not before the first request of the run', async () => {
    // One broad OAI prefix request (cs) returns a single cs.GT paper — below
    // the 5-paper threshold, so fill-ups fire. Two fill-up steps each return 0
    // new papers, so both steps run. Total network requests: 1 broad + 2
    // fill-up = 3 → exactly 2 spacing sleeps:
    //   - broad → fill-up step 1 (the broad→fill-up boundary)
    //   - fill-up step 1 → fill-up step 2 (between consecutive fill-ups)
    // and NONE before the broad request (the first of the run).
    const harvestOaiImpl = vi
      .fn()
      // Broad cs fetch: 1 cs.GT paper (below threshold).
      .mockResolvedValueOnce([{ ...examplePaper('seed', ''), categories: ['cs.GT'] }])
      // Fill-up step 1: no new papers (still below threshold → step 2 runs).
      .mockResolvedValueOnce([])
      // Fill-up step 2: no new papers.
      .mockResolvedValueOnce([]);
    const spacingMsImpl = vi.fn(() => 4001);
    const sleepImpl = vi.fn().mockResolvedValue();

    await harvest(
      {
        ...baseWindow,
        mode: 'oai-only',
        selectedSubcategories: ['cs.GT'],
        fillupSchedule: [3, 7],
        minPapersPerSubcategory: 5,
      },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl: vi.fn(),
        spacingMsImpl,
        sleepImpl,
      }
    );

    // 3 requests total (broad + 2 fill-up steps).
    expect(harvestOaiImpl).toHaveBeenCalledTimes(3);
    // 2 spacing sleeps — one fewer than the request count (no leading delay).
    expect(sleepImpl).toHaveBeenCalledTimes(2);
    expect(sleepImpl).toHaveBeenCalledWith(4001);
  });

  it('does not sleep before the very first request when a single broad fetch triggers exactly one fill-up step', async () => {
    // 1 broad request + 1 fill-up step (the fill returns enough to reach the
    // threshold so no further steps fire) = 2 requests → exactly 1 sleep
    // (broad → fill-up). Proves the first request of the run is never spaced.
    const harvestOaiImpl = vi
      .fn()
      .mockResolvedValueOnce([{ ...examplePaper('seed', ''), categories: ['cs.GT'] }])
      .mockResolvedValueOnce([
        announcedPaper('f1', 'cs.GT', '2026-04-24', '2026-04-27'),
        announcedPaper('f2', 'cs.GT', '2026-04-24', '2026-04-27'),
        announcedPaper('f3', 'cs.GT', '2026-04-24', '2026-04-27'),
        announcedPaper('f4', 'cs.GT', '2026-04-24', '2026-04-27'),
      ]);
    const sleepImpl = vi.fn().mockResolvedValue();

    await harvest(
      {
        ...baseWindow,
        mode: 'oai-only',
        selectedSubcategories: ['cs.GT'],
        fillupSchedule: [3, 7, 14],
        minPapersPerSubcategory: 5,
      },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl: vi.fn(),
        sleepImpl,
      }
    );

    expect(harvestOaiImpl).toHaveBeenCalledTimes(2); // broad + 1 fill-up step
    expect(sleepImpl).toHaveBeenCalledTimes(1); // only the broad→fill-up gap
  });

  it('sleeps BETWEEN consecutive Atom subcategory requests in atom-only mode', async () => {
    const fetchAtomImpl = vi
      .fn()
      .mockResolvedValueOnce([examplePaper('2604.0001', 'cs.AI')])
      .mockResolvedValueOnce([examplePaper('2604.0002', 'cs.LG')]);
    const spacingMsImpl = vi.fn(() => 3777);
    const sleepImpl = vi.fn().mockResolvedValue();

    await harvest(baseWindow, {
      password: 'pw',
      abortSignal: { aborted: false },
      fetchAtomImpl,
      harvestOaiImpl: vi.fn(),
      spacingMsImpl,
      sleepImpl,
    });

    // Two subcategories → one spacing sleep between them.
    expect(fetchAtomImpl).toHaveBeenCalledTimes(2);
    expect(sleepImpl).toHaveBeenCalledTimes(1);
    expect(sleepImpl).toHaveBeenCalledWith(3777);
  });
});

describe('ingest.harvest — auto mode', () => {
  it('uses OAI for all prefixes when OAI succeeds', async () => {
    const harvestOaiImpl = vi
      .fn()
      .mockResolvedValueOnce([{ ...examplePaper('A', ''), categories: ['cs.AI'] }])
      .mockResolvedValueOnce([{ ...examplePaper('B', ''), categories: ['stat.ML'] }]);
    const fetchAtomImpl = vi.fn();

    const result = await harvest(
      { ...baseWindow, mode: 'auto', selectedSubcategories: ['cs.AI', 'stat.ML'] },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl,
        sleepImpl: noSleep,
      }
    );

    expect(result.modeUsed).toBe('auto-oai');
    expect(fetchAtomImpl).not.toHaveBeenCalled();
  });

  it('falls back to Atom for the failing prefix and all subsequent prefixes', async () => {
    const harvestOaiImpl = vi
      .fn()
      .mockRejectedValueOnce(new ArxivThrottledError('rate limit'))
      .mockResolvedValueOnce([{ ...examplePaper('Z', ''), categories: ['stat.ML'] }]);
    const fetchAtomImpl = vi
      .fn()
      .mockResolvedValueOnce([{ ...examplePaper('A', 'cs.AI'), categories: ['cs.AI'] }])
      .mockResolvedValueOnce([{ ...examplePaper('B', 'stat.ML'), categories: ['stat.ML'] }]);

    const result = await harvest(
      { ...baseWindow, mode: 'auto', selectedSubcategories: ['cs.AI', 'stat.ML'] },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl,
        sleepImpl: noSleep,
      }
    );

    expect(result.modeUsed).toBe('auto-atom');
    expect(harvestOaiImpl).toHaveBeenCalledTimes(1); // tripped on first prefix
    expect(fetchAtomImpl).toHaveBeenCalledTimes(2); // cs.AI then stat.ML
  });

  it('records auto-mixed when first prefix succeeded but second failed', async () => {
    const harvestOaiImpl = vi
      .fn()
      .mockResolvedValueOnce([{ ...examplePaper('A', ''), categories: ['cs.AI'] }])
      .mockRejectedValueOnce(new ArxivThrottledError('rate limit'));
    const fetchAtomImpl = vi
      .fn()
      .mockResolvedValueOnce([{ ...examplePaper('B', 'stat.ML'), categories: ['stat.ML'] }]);

    const result = await harvest(
      { ...baseWindow, mode: 'auto', selectedSubcategories: ['cs.AI', 'stat.ML'] },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl,
        sleepImpl: noSleep,
      }
    );

    expect(result.modeUsed).toBe('auto-mixed');
  });

  it('re-throws an abort instead of tripping the breaker and falling back to Atom', async () => {
    const abortSignal = { aborted: false };
    const harvestOaiImpl = vi.fn().mockImplementationOnce(async () => {
      // Abort fires mid-OAI-fetch; harvestOai surfaces it as the abort error.
      abortSignal.aborted = true;
      throw new Error('Operation aborted');
    });
    const fetchAtomImpl = vi.fn();

    await expect(
      harvest(
        { ...baseWindow, mode: 'auto', selectedSubcategories: ['cs.AI'] },
        {
          password: 'pw',
          abortSignal,
          harvestOaiImpl,
          fetchAtomImpl,
          sleepImpl: noSleep,
        }
      )
    ).rejects.toThrow(/aborted/i);
    expect(fetchAtomImpl).not.toHaveBeenCalled();
  });

  it('propagates Atom failure when both paths fail in auto mode', async () => {
    const harvestOaiImpl = vi.fn().mockRejectedValueOnce(new ArxivThrottledError('rate limit'));
    const fetchAtomImpl = vi
      .fn()
      .mockRejectedValueOnce(new ArxivThrottledError('also rate limited'));

    await expect(
      harvest(
        { ...baseWindow, mode: 'auto', selectedSubcategories: ['cs.AI'] },
        {
          password: 'pw',
          abortSignal: { aborted: false },
          harvestOaiImpl,
          fetchAtomImpl,
          sleepImpl: noSleep,
        }
      )
    ).rejects.toBeInstanceOf(ArxivThrottledError);
  });
});

describe('ingest.harvest — fill-ups', () => {
  it('triggers narrow fetch via the chosen driver when a subcat is below threshold', async () => {
    const harvestOaiImpl = vi
      .fn()
      // Broad cs fetch returns 1 cs.GT paper (below threshold)
      .mockResolvedValueOnce([{ ...examplePaper('seed', ''), categories: ['cs.GT'] }])
      // Narrow cs:cs:GT fill-up returns 4 more cs.GT papers
      .mockResolvedValueOnce([
        announcedPaper('f1', 'cs.GT', '2026-04-24', '2026-04-27'),
        announcedPaper('f2', 'cs.GT', '2026-04-24', '2026-04-27'),
        announcedPaper('f3', 'cs.GT', '2026-04-24', '2026-04-27'),
        announcedPaper('f4', 'cs.GT', '2026-04-24', '2026-04-27'),
      ]);

    const result = await harvest(
      {
        ...baseWindow,
        mode: 'oai-only',
        selectedSubcategories: ['cs.GT'],
        fillupSchedule: [3, 7, 14],
        minPapersPerSubcategory: 5,
      },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl: vi.fn(),
        sleepImpl: noSleep,
      }
    );

    expect(harvestOaiImpl).toHaveBeenCalledTimes(2); // broad + 1 fill-up step
    // The second call uses the narrow set
    expect(harvestOaiImpl.mock.calls[1][0]).toMatchObject({ set: 'cs:cs:GT' });
    expect(result.papers).toHaveLength(5);
    expect(result.fillups).toEqual([
      { subcategory: 'cs.GT', triggeredAt: 1, finalCount: 5, stepsUsed: 1 },
    ]);
  });
});

import { clear as clearCache } from '../../../lib/arxiv/cache.js';

describe('ingest.harvest — cache', () => {
  beforeEach(() => clearCache());

  it('serves a cache hit without invoking drivers', async () => {
    // Prime cache by running once
    const harvestOaiImpl1 = vi
      .fn()
      .mockResolvedValueOnce([{ ...examplePaper('A', ''), categories: ['cs.AI'] }]);
    await harvest(
      {
        ...baseWindow,
        mode: 'oai-only',
        selectedSubcategories: ['cs.AI'],
        cacheTtlMinutes: 60,
      },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl: harvestOaiImpl1,
        fetchAtomImpl: vi.fn(),
      }
    );

    // Second run with same window: cache hit, no driver calls
    const harvestOaiImpl2 = vi.fn();
    const result = await harvest(
      {
        ...baseWindow,
        mode: 'oai-only',
        selectedSubcategories: ['cs.AI'],
        cacheTtlMinutes: 60,
      },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl: harvestOaiImpl2,
        fetchAtomImpl: vi.fn(),
      }
    );

    expect(harvestOaiImpl2).not.toHaveBeenCalled();
    expect(result.perPrefix[0]).toMatchObject({ driver: 'cache', cached: true });
    expect(result.papers).toHaveLength(1);
  });

  it('caches broad Atom fetches too (atom-only re-run within TTL skips the driver)', async () => {
    const atomWindow = {
      ...baseWindow,
      mode: 'atom-only',
      selectedSubcategories: ['cs.AI'],
      cacheTtlMinutes: 60,
    };
    // Prime cache with one real fetch.
    const fetchAtomImpl1 = vi.fn().mockResolvedValueOnce([examplePaper('A', 'cs.AI')]);
    await harvest(atomWindow, {
      password: 'pw',
      abortSignal: { aborted: false },
      fetchAtomImpl: fetchAtomImpl1,
      harvestOaiImpl: vi.fn(),
      sleepImpl: noSleep,
    });
    expect(fetchAtomImpl1).toHaveBeenCalledTimes(1);

    // Second run with the same window: cache hit, no Atom call.
    const fetchAtomImpl2 = vi.fn();
    const result = await harvest(atomWindow, {
      password: 'pw',
      abortSignal: { aborted: false },
      fetchAtomImpl: fetchAtomImpl2,
      harvestOaiImpl: vi.fn(),
      sleepImpl: noSleep,
    });

    expect(fetchAtomImpl2).not.toHaveBeenCalled();
    expect(result.perPrefix[0]).toMatchObject({ driver: 'cache', cached: true });
    expect(result.papers).toHaveLength(1);
  });

  it('does not reuse an open-ended OAI harvest on the next day', async () => {
    const harvestOaiImpl = vi.fn().mockResolvedValue([]);
    const config = {
      selectedCategories: ['cs.AI'],
      arxivIngestion: 'oai-only',
      arxivCacheTtlMinutes: 1440,
      lookbackExtensions: [],
    };
    for (const now of ['2026-05-06T22:00:00Z', '2026-05-06T23:00:00Z', '2026-05-07T02:00:00Z']) {
      const window = buildHarvestWindow(config, {
        now: new Date(now),
        coveredThrough: '2026-05-05',
      });
      await harvest(window, {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl: vi.fn(),
        sleepImpl: noSleep,
      });
    }
    expect(harvestOaiImpl).toHaveBeenCalledTimes(2);
  });

  describe('entries of an OAI harvest', () => {
    const config = {
      selectedCategories: ['cs.AI'],
      arxivIngestion: 'oai-only',
      lookbackExtensions: [],
    };
    const archive = [
      announcedPaper('ai', 'cs.AI', '2026-05-04', '2026-05-05'),
      announcedPaper('lg', 'cs.LG', '2026-05-04', '2026-05-05'),
      // The newest announcement holds nothing in the selected category.
      announcedPaper('newest', 'cs.CR', '2026-05-05', '2026-05-06'),
    ];
    const run = (harvestOaiImpl, selectedCategories = ['cs.AI']) =>
      harvest(
        buildHarvestWindow(
          { ...config, selectedCategories },
          { now: new Date('2026-05-06T12:00:00Z'), coveredThrough: '2026-05-04' }
        ),
        {
          password: 'pw',
          abortSignal: { aborted: false },
          harvestOaiImpl,
          fetchAtomImpl: vi.fn(),
          sleepImpl: noSleep,
        }
      );

    it('leave out unselected papers and still report the same coverage', async () => {
      const harvestOaiImpl = vi.fn().mockResolvedValue(archive);
      const first = await run(harvestOaiImpl);
      expect(localStorage.getItem('aparture-arxiv-cache')).not.toContain('"lg"');
      const second = await run(harvestOaiImpl);
      expect(harvestOaiImpl).toHaveBeenCalledTimes(1);
      expect(second.papers).toEqual(first.papers);
      expect(second.coverage).toEqual(first.coverage);
      expect(second.coverage.through).toBe('2026-05-06');
    });

    it('do not serve a run with another category selection', async () => {
      const harvestOaiImpl = vi.fn().mockResolvedValue(archive);
      await run(harvestOaiImpl);
      const { papers } = await run(harvestOaiImpl, ['cs.AI', 'cs.LG']);
      expect(papers.map((p) => p.id).sort()).toEqual(['ai', 'lg']);
    });

    it('cannot fail the harvest when the browser refuses the write', async () => {
      const spy = vi.spyOn(window.Storage.prototype, 'setItem').mockImplementation(() => {
        // Firefox's name for a full quota.
        throw Object.assign(new Error('full'), { name: 'NS_ERROR_DOM_QUOTA_REACHED' });
      });
      onTestFinished(() => spy.mockRestore());
      expect((await run(vi.fn().mockResolvedValue(archive))).papers).toHaveLength(1);
    });
  });

  it('does not cache a list that Atom cut', async () => {
    const fetchAtomImpl = vi.fn(async ({ onTruncated }) => {
      onTruncated();
      return [examplePaper('A', 'cs.AI')];
    });
    const window = {
      ...baseWindow,
      from: '2026-05-07T09:00',
      until: '2026-05-07T10:00',
      selectedSubcategories: ['cs.AI'],
      cacheTtlMinutes: 60,
    };
    const deps = { password: 'pw', abortSignal: { aborted: false }, sleepImpl: noSleep };
    await harvest(window, { ...deps, fetchAtomImpl });
    const second = await harvest(window, { ...deps, fetchAtomImpl });
    expect(fetchAtomImpl).toHaveBeenCalledTimes(2);
    expect(second.truncated).toEqual(['cs.AI']);
  });

  it('atom-only cacheTtlMinutes: 0 disables the broad Atom cache', async () => {
    const atomWindow = {
      ...baseWindow,
      mode: 'atom-only',
      selectedSubcategories: ['cs.AI'],
      cacheTtlMinutes: 0,
    };
    const fetchAtomImpl = vi
      .fn()
      .mockResolvedValueOnce([examplePaper('A', 'cs.AI')])
      .mockResolvedValueOnce([examplePaper('A', 'cs.AI')]);
    await harvest(atomWindow, {
      password: 'pw',
      abortSignal: { aborted: false },
      fetchAtomImpl,
      harvestOaiImpl: vi.fn(),
      sleepImpl: noSleep,
    });
    await harvest(atomWindow, {
      password: 'pw',
      abortSignal: { aborted: false },
      fetchAtomImpl,
      harvestOaiImpl: vi.fn(),
      sleepImpl: noSleep,
    });
    expect(fetchAtomImpl).toHaveBeenCalledTimes(2);
  });
});

describe('ingest.harvest — windowSemantics', () => {
  it('drops updated-not-created papers when submitted-only', async () => {
    const harvestOaiImpl = vi.fn().mockResolvedValueOnce([
      {
        ...examplePaper('NEW', ''),
        categories: ['cs.AI'],
        published: '2026-04-28',
        updated: '2026-04-28',
      },
      announcedPaper('OLD-V2', 'cs.AI', '2025-01-01', '2026-04-29', { revised: true }),
    ]);

    const result = await harvest(
      {
        ...baseWindow,
        mode: 'oai-only',
        selectedSubcategories: ['cs.AI'],
        windowSemantics: 'submitted-only',
      },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl: vi.fn(),
      }
    );

    expect(result.papers.map((p) => p.id)).toEqual(['NEW']);
  });

  it('drops v2-of-old papers from fill-up records when submitted-only', async () => {
    // Broad fetch: 1 paper (below the 5-paper threshold) — triggers fill-up.
    // Fill-up step 1 returns a mix: a newly-submitted paper inside the
    // step's window AND a v2-of-old update whose original submission predates
    // every fill-up step. Under submitted-only the v2-of-old must be dropped.
    const harvestOaiImpl = vi
      .fn()
      .mockResolvedValueOnce([
        {
          ...examplePaper('NEW-BROAD', ''),
          categories: ['cs.GT'],
          published: '2026-04-28',
          updated: '2026-04-28',
        },
      ])
      .mockResolvedValueOnce([
        announcedPaper('NEW-FILLUP', 'cs.GT', '2026-04-24', '2026-04-27'),
        announcedPaper('OLD-V2-IN-FILLUP', 'cs.GT', '2024-01-01', '2026-04-27', { revised: true }),
      ]);

    const result = await harvest(
      {
        ...baseWindow,
        from: '2026-04-28',
        until: '2026-04-29',
        mode: 'oai-only',
        selectedSubcategories: ['cs.GT'],
        fillupSchedule: [3],
        minPapersPerSubcategory: 5,
        windowSemantics: 'submitted-only',
      },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl: vi.fn(),
        sleepImpl: noSleep,
      }
    );

    expect(result.papers.map((p) => p.id).sort()).toEqual(['NEW-BROAD', 'NEW-FILLUP']);
  });

  it('keeps v2-of-old papers from fill-ups when submitted-or-updated', async () => {
    const harvestOaiImpl = vi
      .fn()
      .mockResolvedValueOnce([
        {
          ...examplePaper('NEW-BROAD', ''),
          categories: ['cs.GT'],
          published: '2026-04-28',
          updated: '2026-04-28',
        },
      ])
      .mockResolvedValueOnce([
        announcedPaper('OLD-V2-IN-FILLUP', 'cs.GT', '2024-01-01', '2026-04-27', { revised: true }),
      ]);

    const result = await harvest(
      {
        ...baseWindow,
        from: '2026-04-28',
        until: '2026-04-29',
        mode: 'oai-only',
        selectedSubcategories: ['cs.GT'],
        fillupSchedule: [3],
        minPapersPerSubcategory: 5,
        windowSemantics: 'submitted-or-updated',
      },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl: vi.fn(),
        sleepImpl: noSleep,
      }
    );

    expect(result.papers.map((p) => p.id).sort()).toEqual(['NEW-BROAD', 'OLD-V2-IN-FILLUP']);
  });

  it('keeps updated-not-created papers when submitted-or-updated', async () => {
    const harvestOaiImpl = vi.fn().mockResolvedValueOnce([
      {
        ...examplePaper('NEW', ''),
        categories: ['cs.AI'],
        published: '2026-04-28',
        updated: '2026-04-28',
      },
      announcedPaper('OLD-V2', 'cs.AI', '2025-01-01', '2026-04-29', { revised: true }),
    ]);

    const result = await harvest(
      {
        ...baseWindow,
        mode: 'oai-only',
        selectedSubcategories: ['cs.AI'],
        windowSemantics: 'submitted-or-updated',
      },
      {
        password: 'pw',
        abortSignal: { aborted: false },
        harvestOaiImpl,
        fetchAtomImpl: vi.fn(),
      }
    );

    expect(result.papers.map((p) => p.id).sort()).toEqual(['NEW', 'OLD-V2']);
  });
});

describe('ingest.harvest — Atom requests', () => {
  // Atom selects on submission date and returns at most 300 papers, so it is
  // asked for the submission dates that the wanted announcements can hold.
  const deps = (fetchAtomImpl, harvestOaiImpl = vi.fn()) => ({
    password: 'pw',
    abortSignal: { aborted: false },
    fetchAtomImpl,
    harvestOaiImpl,
    sleepImpl: noSleep,
  });
  // Thursday. Announcement dates run Monday to Friday.
  const config = {
    selectedCategories: ['cs.LG'],
    arxivIngestion: 'atom-only',
    arxivCacheTtlMinutes: 0,
    lookbackExtensions: [],
  };
  const now = new Date('2026-05-07T12:00:00Z');
  const requested = (mock) => mock.mock.calls.map(([{ from, until }]) => [from, until]);
  const atomPaper = (id, published) => ({
    ...examplePaper(id, 'cs.LG'),
    published,
    updated: published,
    revised: false,
  });

  it('asks a first run for the submission dates of the newest announcements', async () => {
    const fetchAtomImpl = vi.fn().mockResolvedValue([atomPaper('A', '2026-05-06T12:00:00Z')]);
    await harvest(buildHarvestWindow(config, { now }), deps(fetchAtomImpl));
    expect(requested(fetchAtomImpl)).toEqual([['2026-05-02', '2026-05-07']]);
  });

  it('asks a later run for everything since the covered announcement', async () => {
    const fetchAtomImpl = vi.fn().mockResolvedValue([]);
    const window = buildHarvestWindow(config, { now, coveredThrough: '2026-04-30' });
    const result = await harvest(window, deps(fetchAtomImpl));
    expect(requested(fetchAtomImpl)).toEqual([['2026-04-26', '2026-05-07']]);
    expect(result.coverage.through).toBe('2026-04-30');
  });

  it('reaches back once more when a first run finds nothing recent', async () => {
    const fetchAtomImpl = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        atomPaper('NEWEST', '2026-04-30T12:00:00Z'),
        atomPaper('EARLIER', '2026-04-29T12:00:00Z'),
      ]);
    const result = await harvest(buildHarvestWindow(config, { now }), deps(fetchAtomImpl));
    expect(requested(fetchAtomImpl)).toEqual([
      ['2026-05-02', '2026-05-07'],
      ['2026-04-30', '2026-05-07'],
    ]);
    expect(result.papers.map((p) => p.id)).toEqual(['NEWEST']);
  });

  it('uses the same dates when auto mode falls back from OAI', async () => {
    const harvestOaiImpl = vi.fn().mockRejectedValueOnce(new ArxivThrottledError('rate limit'));
    const fetchAtomImpl = vi.fn().mockResolvedValue([atomPaper('A', '2026-05-06T12:00:00Z')]);
    const window = buildHarvestWindow({ ...config, arxivIngestion: 'auto' }, { now });
    await harvest(window, deps(fetchAtomImpl, harvestOaiImpl));
    expect(requested(harvestOaiImpl)).toEqual([['2026-04-30', null]]);
    expect(requested(fetchAtomImpl)).toEqual([['2026-05-02', '2026-05-07']]);
  });

  it('halves a full range down to an hour, spacing each request, then warns', async () => {
    // The range is in UTC wherever the reader is.
    vi.stubEnv('TZ', 'Pacific/Kiritimati');
    onTestFinished(() => vi.unstubAllEnvs());
    const fetchAtomImpl = vi.fn(async ({ from, until, onTruncated }) => {
      onTruncated?.();
      return [atomPaper(`${from}-${until}`, '2026-05-06T12:00:00Z')];
    });
    const sleepImpl = vi.fn(noSleep);
    const waitForResume = vi.fn(async () => {});
    const window = {
      ...baseWindow,
      from: '2026-05-07T08:00',
      until: '2026-05-07T10:00',
      selectedSubcategories: ['cs.LG'],
    };
    const statusCallback = vi.fn();
    const result = await harvest(window, {
      ...deps(fetchAtomImpl),
      sleepImpl,
      waitForResume,
      statusCallback,
    });
    expect(requested(fetchAtomImpl)).toEqual([
      ['2026-05-07T08:00', '2026-05-07T10:00'],
      ['2026-05-07T08:00', '2026-05-07T09:00'],
      ['2026-05-07T09:00', '2026-05-07T10:00'],
    ]);
    expect(result.truncated).toEqual(['cs.LG']);
    expect(
      statusCallback.mock.calls.filter(([msg]) => /cs\.LG.*may be missing/.test(msg))
    ).toHaveLength(2);
    expect(sleepImpl).toHaveBeenCalledTimes(2);
    expect(waitForResume).toHaveBeenCalledTimes(3);
  });
});

describe('ingest.harvest — failures after part of the papers arrived', () => {
  const window = {
    ...baseWindow,
    mode: 'auto',
    selectedSubcategories: ['cs.LG', 'cs.GL'],
    fillupSchedule: [3, 7],
    minPapersPerSubcategory: 2,
  };
  const main = [1, 2, 3].map((i) =>
    announcedPaper(`main-${i}`, 'cs.LG', '2026-04-27', '2026-04-28')
  );
  const older = { ...examplePaper('older', 'cs.GL'), published: '2026-04-24T12:00:00Z' };
  const throttled = new ArxivThrottledError('arXiv rate limit');
  const deps = (harvestOaiImpl, fetchAtomImpl) => ({
    password: 'pw',
    abortSignal: { aborted: false },
    harvestOaiImpl,
    fetchAtomImpl,
    sleepImpl: noSleep,
    statusCallback: vi.fn(),
  });

  it('asks Atom for a fill-up that OAI refused in auto mode', async () => {
    const oai = vi.fn().mockResolvedValueOnce(main).mockRejectedValue(throttled);
    const atom = vi.fn().mockResolvedValueOnce([older]).mockResolvedValue([]);
    const result = await harvest(window, deps(oai, atom));
    expect(result.papers.map((p) => p.id).sort()).toEqual(['main-1', 'main-2', 'main-3', 'older']);
    expect(result.modeUsed).toBe('auto-mixed');
    // The second fill-up step goes straight to Atom.
    expect(oai).toHaveBeenCalledTimes(2);
    expect(atom).toHaveBeenCalledTimes(2);
  });

  it('keeps the finished harvest when no source answers a fill-up', async () => {
    const oai = vi.fn().mockResolvedValueOnce(main).mockRejectedValue(throttled);
    const run = deps(oai, vi.fn().mockRejectedValue(throttled));
    const result = await harvest(window, run);
    expect(result.papers).toHaveLength(3);
    expect(result.fillups).toEqual([
      expect.objectContaining({ subcategory: 'cs.GL', finalCount: 0, error: 'arXiv rate limit' }),
    ]);
    expect(run.statusCallback).toHaveBeenCalledWith(
      expect.stringMatching(/No older papers could be added for cs\.GL/)
    );
  });

  it('still ends the harvest when Stop lands during a fill-up', async () => {
    const oai = vi
      .fn()
      .mockResolvedValueOnce(main)
      .mockRejectedValue(new Error('Operation aborted'));
    await expect(harvest(window, deps(oai, vi.fn()))).rejects.toThrow('Operation aborted');
  });

  describe('through the real drivers and routes', () => {
    const timeout = () => Promise.reject(new DOMException('timed out', 'TimeoutError'));
    const busy = async () => new Response('', { status: 503 });
    const emptyList = async () => new Response('<OAI-PMH><ListRecords></ListRecords></OAI-PMH>');
    const emptyFeed = async () => new Response('<feed></feed>');

    async function run(oai, atom, options) {
      vi.stubEnv('ACCESS_PASSWORD', 'pw');
      for (const method of ['log', 'warn', 'error']) {
        vi.spyOn(console, method).mockImplementation(() => {});
      }
      onTestFinished(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
      });
      vi.stubGlobal('fetch', (url) => (new URL(url).pathname === '/oai' ? oai() : atom()));
      const driver = { fetchImpl: await createArxivFetch(), sleepImpl: noSleep };
      return harvest(
        { ...window, ...options },
        deps(
          (args) => harvestOai({ ...args, ...driver }),
          (args) => fetchAtom({ ...args, ...driver })
        )
      );
    }

    it('stays on OAI after one timeout', async () => {
      const oai = vi.fn(emptyList).mockImplementationOnce(timeout);
      const atom = vi.fn(emptyFeed);
      const result = await run(oai, atom, { minPapersPerSubcategory: 0 });
      expect(oai).toHaveBeenCalledTimes(2);
      expect(atom).not.toHaveBeenCalled();
      expect(result.modeUsed).toBe('auto-oai');
    });

    it.each([
      ['a hanging', timeout, 2],
      ['a busy', busy, 4],
    ])('turns from %s OAI endpoint to Atom', async (_, answer, requests) => {
      const oai = vi.fn(answer);
      const result = await run(oai, vi.fn(emptyFeed), { minPapersPerSubcategory: 0 });
      expect(oai).toHaveBeenCalledTimes(requests);
      expect(result.modeUsed).toBe('auto-atom');
    });

    it.each([
      ['does not answer', timeout, 1],
      ['is busy', busy, 2],
    ])('gives up a fill-up early when arXiv %s', async (_, answer, requests) => {
      const oai = vi.fn(answer).mockImplementationOnce(emptyList);
      const atom = vi.fn(answer);
      const { fillups } = await run(oai, atom);
      // The first OAI request is the main window.
      expect(oai).toHaveBeenCalledTimes(1 + requests);
      expect(atom).toHaveBeenCalledTimes(requests);
      expect(fillups.every((f) => f.error)).toBe(true);
    });
  });
});

describe('ingest.harvest — fill-up dates', () => {
  it('covers the announcement dates just before the main window', async () => {
    const harvestOaiImpl = vi
      .fn()
      .mockResolvedValueOnce([announcedPaper('MAIN', 'cs.GT', '2026-05-06', '2026-05-07')])
      .mockResolvedValueOnce([
        announcedPaper('IN', 'cs.GT', '2026-05-04', '2026-05-05'),
        announcedPaper('OUT', 'cs.GT', '2026-04-28', '2026-04-29'),
      ]);
    const window = buildHarvestWindow(
      {
        selectedCategories: ['cs.GT'],
        arxivIngestion: 'oai-only',
        arxivCacheTtlMinutes: 0,
        lookbackExtensions: [3],
      },
      { now: new Date('2026-05-07T12:00:00Z') }
    );
    const result = await harvest(window, {
      password: 'pw',
      abortSignal: { aborted: false },
      harvestOaiImpl,
      fetchAtomImpl: vi.fn(),
      sleepImpl: noSleep,
    });
    expect(harvestOaiImpl.mock.calls[1][0]).toMatchObject({
      set: 'cs:cs:GT',
      from: '2026-05-04',
      until: '2026-05-06',
    });
    expect(result.papers.map((p) => p.id).sort()).toEqual(['IN', 'MAIN']);
  });
});
