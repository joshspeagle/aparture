import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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

const examplePaper = (id, category) => ({
  id,
  title: `Paper ${id}`,
  abstract: 'abs',
  authors: ['A'],
  published: '2026-04-28T00:00:00Z',
  updated: '2026-04-28T00:00:00Z',
  categories: [category],
  pdfUrl: `https://export.arxiv.org/pdf/${id}.pdf`,
  fetchedCategory: category,
});

// A record as OAI-PMH reports it, with the date arXiv announced it.
const announcedPaper = (id, category, published, announced, extra = {}) => ({
  ...examplePaper(id, category),
  published,
  updated: published,
  announced,
  revised: false,
  ...extra,
});

const windowOf = (...selectedSubcategories) => ({
  today: '2026-04-29',
  from: '2026-04-28',
  until: null,
  since: '2026-04-28',
  selectedSubcategories,
});

const throttled = new ArxivThrottledError('rate limit');
const oaiDown = () => vi.fn().mockRejectedValue(throttled);
const deps = (more) => ({
  password: 'pw',
  abortSignal: { aborted: false },
  harvestOaiImpl: vi.fn(),
  fetchAtomImpl: vi.fn(),
  sleepImpl: noSleep,
  ...more,
});

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ingest.harvest over OAI', () => {
  it('sends one request per top-level set and none to Atom', async () => {
    const harvestOaiImpl = vi
      .fn()
      .mockResolvedValueOnce([
        { ...examplePaper('A', 'cs.AI'), categories: ['cs.AI', 'cs.LG'] },
        examplePaper('B', 'cs.LG'),
      ])
      .mockResolvedValueOnce([examplePaper('C', 'stat.ML')]);
    const fetchAtomImpl = vi.fn();

    const result = await harvest(
      windowOf('cs.AI', 'cs.LG', 'stat.ML'),
      deps({ harvestOaiImpl, fetchAtomImpl })
    );

    expect(harvestOaiImpl.mock.calls.map(([{ set }]) => set)).toEqual(['cs', 'stat']);
    expect(result.papers).toHaveLength(3);
    expect(fetchAtomImpl).not.toHaveBeenCalled();
  });

  it('filters records to selected subcategories and assigns fetchedCategory', async () => {
    const harvestOaiImpl = vi
      .fn()
      .mockResolvedValueOnce([
        examplePaper('A', 'cs.AI'),
        examplePaper('B', 'cs.OS'),
        { ...examplePaper('C', ''), categories: ['cs.LG', 'cs.AI'] },
      ]);
    const { papers } = await harvest(windowOf('cs.AI', 'cs.LG'), deps({ harvestOaiImpl }));
    // 'C' is in both, and cs.AI is the first selected one.
    expect(papers.map((p) => [p.id, p.fetchedCategory]).sort()).toEqual([
      ['A', 'cs.AI'],
      ['C', 'cs.AI'],
    ]);
  });

  it('sorts papers by published descending', async () => {
    const harvestOaiImpl = vi.fn().mockResolvedValueOnce([
      { ...examplePaper('A', 'cs.AI'), published: '2026-04-28T00:00:00Z' },
      { ...examplePaper('B', 'cs.AI'), published: '2026-04-29T00:00:00Z' },
    ]);
    const { papers } = await harvest(windowOf('cs.AI'), deps({ harvestOaiImpl }));
    expect(papers.map((p) => p.id)).toEqual(['B', 'A']);
  });

  it('drops papers that were only updated', async () => {
    const harvestOaiImpl = vi
      .fn()
      .mockResolvedValueOnce([
        announcedPaper('NEW', 'cs.AI', '2026-04-28', '2026-04-29'),
        announcedPaper('OLD-V2', 'cs.AI', '2025-01-01', '2026-04-29', { revised: true }),
      ]);
    const { papers } = await harvest(windowOf('cs.AI'), deps({ harvestOaiImpl }));
    expect(papers.map((p) => p.id)).toEqual(['NEW']);
  });
});

describe('ingest.harvest when OAI fails', () => {
  it('asks Atom for each category of the failing set and of all that follow', async () => {
    const harvestOaiImpl = oaiDown();
    const fetchAtomImpl = vi
      .fn()
      .mockResolvedValueOnce([examplePaper('A', 'cs.AI')])
      .mockResolvedValueOnce([examplePaper('B', 'cs.LG')])
      .mockResolvedValueOnce([examplePaper('C', 'stat.ML')]);

    const { papers } = await harvest(
      windowOf('cs.AI', 'cs.LG', 'stat.ML'),
      deps({ harvestOaiImpl, fetchAtomImpl })
    );

    expect(harvestOaiImpl).toHaveBeenCalledTimes(1);
    expect(fetchAtomImpl.mock.calls.map(([{ subcategory }]) => subcategory)).toEqual([
      'cs.AI',
      'cs.LG',
      'stat.ML',
    ]);
    expect(papers.map((p) => p.id).sort()).toEqual(['A', 'B', 'C']);
  });

  it('keeps the papers of the sets before the failure', async () => {
    const harvestOaiImpl = vi
      .fn()
      .mockResolvedValueOnce([examplePaper('A', 'cs.AI')])
      .mockRejectedValueOnce(throttled);
    const fetchAtomImpl = vi.fn().mockResolvedValueOnce([examplePaper('B', 'stat.ML')]);
    const { papers } = await harvest(
      windowOf('cs.AI', 'stat.ML'),
      deps({ harvestOaiImpl, fetchAtomImpl })
    );
    expect(papers.map((p) => p.id).sort()).toEqual(['A', 'B']);
  });

  it('dedupes papers cross-listed across selected subcategories', async () => {
    const shared = { ...examplePaper('2604.SHARED', 'cs.AI'), categories: ['cs.AI', 'cs.LG'] };
    const fetchAtomImpl = vi
      .fn()
      .mockResolvedValueOnce([shared])
      .mockResolvedValueOnce([{ ...shared, fetchedCategory: 'cs.LG' }]);
    const { papers } = await harvest(
      windowOf('cs.AI', 'cs.LG'),
      deps({ harvestOaiImpl: oaiDown(), fetchAtomImpl })
    );
    expect(papers).toEqual([shared]);
  });

  it('passes on the failure of Atom too', async () => {
    const fetchAtomImpl = vi.fn().mockRejectedValueOnce(new ArxivThrottledError('also limited'));
    await expect(
      harvest(windowOf('cs.AI'), deps({ harvestOaiImpl: oaiDown(), fetchAtomImpl }))
    ).rejects.toThrow('also limited');
  });
});

describe('ingest.harvest after Stop', () => {
  it('re-throws an abort instead of falling back to Atom', async () => {
    const abortSignal = { aborted: false };
    const harvestOaiImpl = vi.fn().mockImplementationOnce(async () => {
      abortSignal.aborted = true;
      throw new Error('Operation aborted');
    });
    const fetchAtomImpl = vi.fn();
    await expect(
      harvest(windowOf('cs.AI'), deps({ abortSignal, harvestOaiImpl, fetchAtomImpl }))
    ).rejects.toThrow('Operation aborted');
    expect(fetchAtomImpl).not.toHaveBeenCalled();
  });

  it.each([
    ['OAI', [examplePaper('A', 'cs.AI')]],
    ['Atom', throttled],
  ])('during the inter-request spacing sends no further request to %s', async (_, first) => {
    const controller = new AbortController();
    const harvestOaiImpl = vi.fn(async () => {
      if (first === throttled) throw first;
      return first;
    });
    const fetchAtomImpl = vi.fn();
    // A real 3–5 s spacing sleep; Stop lands 20 ms into it.
    const sleepImpl = vi.fn((ms) => new Promise((r) => setTimeout(r, ms)));
    setTimeout(() => controller.abort(), 20);

    const started = Date.now();
    await expect(
      harvest(
        windowOf('cs.AI', 'stat.ML'),
        deps({
          abortSignal: controller.signal,
          harvestOaiImpl,
          fetchAtomImpl,
          spacingMsImpl: () => 4000,
          sleepImpl,
        })
      )
    ).rejects.toThrow('Operation aborted');

    expect(Date.now() - started).toBeLessThan(2_000);
    expect(harvestOaiImpl).toHaveBeenCalledTimes(1);
    expect(fetchAtomImpl).not.toHaveBeenCalled();
  });

  it('does not return a harvest that was stopped during its last request', async () => {
    const controller = new AbortController();
    const harvestOaiImpl = vi.fn(async () => {
      controller.abort();
      return [examplePaper('A', 'cs.AI')];
    });
    await expect(
      harvest(windowOf('cs.AI'), deps({ abortSignal: controller.signal, harvestOaiImpl }))
    ).rejects.toThrow('Operation aborted');
  });
});

describe('ingest.harvest: jittered inter-request spacing', () => {
  it('sleeps between consecutive OAI requests, and not before the first', async () => {
    const harvestOaiImpl = vi.fn().mockResolvedValue([]);
    const sleepImpl = vi.fn().mockResolvedValue();
    await harvest(
      windowOf('cs.AI', 'stat.ML'),
      deps({ harvestOaiImpl, spacingMsImpl: () => 4242, sleepImpl })
    );
    expect(harvestOaiImpl).toHaveBeenCalledTimes(2);
    expect(sleepImpl.mock.calls).toEqual([[4242]]);
  });

  it('sleeps between a failed OAI request and the Atom requests after it', async () => {
    const fetchAtomImpl = vi.fn(async ({ subcategory }) => [
      examplePaper(subcategory, subcategory),
    ]);
    const sleepImpl = vi.fn().mockResolvedValue();
    await harvest(
      windowOf('cs.AI', 'cs.LG'),
      deps({ harvestOaiImpl: oaiDown(), fetchAtomImpl, spacingMsImpl: () => 3777, sleepImpl })
    );
    expect(fetchAtomImpl).toHaveBeenCalledTimes(2);
    expect(sleepImpl.mock.calls).toEqual([[3777], [3777]]);
  });
});

describe('ingest.harvest: Atom requests', () => {
  // Atom selects on submission date and returns at most 300 papers, so it is
  // asked for the submission dates that the wanted announcements can hold.
  // Thursday. Announcement dates run Monday to Friday.
  const now = new Date('2026-05-07T12:00:00Z');
  const windowFor = (options) => buildHarvestWindow({ categories: ['cs.LG'], now, ...options });
  const requested = (mock) => mock.mock.calls.map(([{ from, until }]) => [from, until]);
  const atomPaper = (id, published) => ({
    ...examplePaper(id, 'cs.LG'),
    published,
    updated: published,
    revised: false,
  });

  it('asks a first run for the submission dates of the newest announcements', async () => {
    const harvestOaiImpl = oaiDown();
    const fetchAtomImpl = vi.fn().mockResolvedValue([atomPaper('A', '2026-05-06T12:00:00Z')]);
    await harvest(windowFor(), deps({ harvestOaiImpl, fetchAtomImpl }));
    expect(requested(harvestOaiImpl)).toEqual([['2026-04-30', null]]);
    expect(requested(fetchAtomImpl)).toEqual([['2026-05-02', '2026-05-07']]);
  });

  it('asks a later run for everything since the covered announcement', async () => {
    const fetchAtomImpl = vi.fn().mockResolvedValue([]);
    const result = await harvest(
      windowFor({ coveredThrough: '2026-04-30' }),
      deps({ harvestOaiImpl: oaiDown(), fetchAtomImpl })
    );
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
    const result = await harvest(windowFor(), deps({ harvestOaiImpl: oaiDown(), fetchAtomImpl }));
    expect(requested(fetchAtomImpl)).toEqual([
      ['2026-05-02', '2026-05-07'],
      ['2026-04-30', '2026-05-07'],
    ]);
    expect(result.papers.map((p) => p.id)).toEqual(['NEWEST']);
  });

  it('halves a full range down to an hour, spacing each request, then warns', async () => {
    // The range is in UTC wherever the reader is.
    vi.stubEnv('TZ', 'Pacific/Kiritimati');
    // Everything before the last two hours of the day fits.
    const fetchAtomImpl = vi.fn(async ({ from, until, onTruncated }) => {
      if (until >= '2026-05-07T23' || until.length === 10) onTruncated?.();
      return [atomPaper(`${from}-${until}`, '2026-05-06T12:00:00Z')];
    });
    const sleepImpl = vi.fn(noSleep);
    const statusCallback = vi.fn();
    const result = await harvest(
      windowFor(),
      deps({ harvestOaiImpl: oaiDown(), fetchAtomImpl, sleepImpl, statusCallback })
    );
    const ranges = requested(fetchAtomImpl);
    expect(ranges.slice(0, 3)).toEqual([
      ['2026-05-02', '2026-05-07'],
      ['2026-05-02T00:00', '2026-05-04T23:59'],
      ['2026-05-04T23:59', '2026-05-07T23:59'],
    ]);
    const minutes = ([from, until]) => (Date.parse(`${until}Z`) - Date.parse(`${from}Z`)) / 60_000;
    expect(minutes(ranges.at(-1))).toBeLessThanOrEqual(60);
    expect(result.truncated).toEqual(['cs.LG']);
    expect(statusCallback).toHaveBeenCalledWith(expect.stringMatching(/cs\.LG.*may be missing/));
    // OAI had the first request.
    expect(sleepImpl).toHaveBeenCalledTimes(ranges.length);
  });
});

describe('ingest.harvest through the real drivers and routes', () => {
  const timeout = () => Promise.reject(new DOMException('timed out', 'TimeoutError'));
  const busy = async () => new Response('', { status: 503 });
  const emptyList = async () => new Response('<OAI-PMH><ListRecords></ListRecords></OAI-PMH>');
  const emptyFeed = async () => new Response('<feed></feed>');

  async function run(oai, atom) {
    vi.stubEnv('ACCESS_PASSWORD', 'pw');
    for (const method of ['log', 'error']) {
      vi.spyOn(console, method).mockImplementation(() => {});
    }
    vi.stubGlobal('fetch', (url) => (new URL(url).pathname === '/oai' ? oai() : atom()));
    const driver = { fetchImpl: await createArxivFetch(), sleepImpl: noSleep };
    return harvest(
      windowOf('cs.LG', 'cs.GL'),
      deps({
        harvestOaiImpl: (args) => harvestOai({ ...args, ...driver }),
        fetchAtomImpl: (args) => fetchAtom({ ...args, ...driver }),
      })
    );
  }

  it('stays on OAI after one timeout', async () => {
    const oai = vi.fn(emptyList).mockImplementationOnce(timeout);
    const atom = vi.fn(emptyFeed);
    await run(oai, atom);
    expect(oai).toHaveBeenCalledTimes(2);
    expect(atom).not.toHaveBeenCalled();
  });

  it.each([
    ['a hanging', timeout, 2],
    ['a busy', busy, 4],
  ])('turns from %s OAI endpoint to Atom', async (_, answer, requests) => {
    const oai = vi.fn(answer);
    const atom = vi.fn(emptyFeed);
    await run(oai, atom);
    expect(oai).toHaveBeenCalledTimes(requests);
    expect(atom).toHaveBeenCalledTimes(2);
  });
});
