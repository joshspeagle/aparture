import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import {
  useAnalyzerPersistence,
  readInitialConfig,
  DEFAULT_CONFIG,
  migrateLegacyConfig,
} from '../../../hooks/useAnalyzerPersistence.js';
import { useAnalyzerStore, initialState } from '../../../stores/analyzerStore.js';
import { DEFAULT_MODEL_ID } from '../../../utils/models.js';

const STORAGE_KEY = 'arxivAnalyzerState';

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ id: 'sess-x', bytesWritten: 0 }),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function makeProps(overrides = {}) {
  return {
    config: { selectedCategories: ['cs.AI'], filterModel: 'gemini-3-flash' },
    results: { allPapers: [], scoredPapers: [], finalRanking: [] },
    filterResults: { total: 0, yes: [], maybe: [], no: [] },
    processingTiming: {},
    testState: {},
    podcastDuration: '15min',
    notebookLMModel: 'standard',
    notebookLMContent: null,
    password: 'test-pw',
    isAuthenticated: true,
    setResults: vi.fn(),
    setFilterResults: vi.fn(),
    setProcessingTiming: vi.fn(),
    setTestState: vi.fn(),
    setPodcastDuration: vi.fn(),
    setNotebookLMModel: vi.fn(),
    setNotebookLMContent: vi.fn(),
    setPassword: vi.fn(),
    setIsAuthenticated: vi.fn(),
    ...overrides,
  };
}

describe('readInitialConfig', () => {
  it('returns DEFAULT_CONFIG when storage is empty', () => {
    expect(readInitialConfig()).toEqual(DEFAULT_CONFIG);
  });

  it('restores config from a tiered hot blob', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        config: { ...DEFAULT_CONFIG, selectedCategories: ['stat.ML'] },
        sessionId: 'sess-1',
      })
    );
    expect(readInitialConfig().selectedCategories).toEqual(['stat.ML']);
  });

  it('restores config from a legacy blob (results inline)', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        config: { ...DEFAULT_CONFIG, daysBack: 7 },
        results: { allPapers: [{ id: '1' }] },
      })
    );
    expect(readInitialConfig().daysBack).toBe(7);
  });

  // Regression for the neutral-defaults change (2026-07): the shipped
  // DEFAULT_CONFIG now carries a bracketed template profile and a 2-category
  // starter set. A saved config from an older version must keep its own
  // scoringCriteria and selectedCategories through the migration ladder —
  // the new defaults apply to fresh installs only.
  it('a saved profile and category list survive migration from an older config version', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        config: {
          ...DEFAULT_CONFIG,
          version: 7,
          scoringCriteria: 'my hand-written research profile',
          selectedCategories: ['astro-ph.GA', 'astro-ph.SR', 'stat.ME'],
        },
      })
    );
    const config = readInitialConfig();
    expect(config.version).toBe(DEFAULT_CONFIG.version);
    expect(config.scoringCriteria).toBe('my hand-written research profile');
    expect(config.selectedCategories).toEqual(['astro-ph.GA', 'astro-ph.SR', 'stat.ME']);
    expect(config.scoringCriteria).not.toBe(DEFAULT_CONFIG.scoringCriteria);
  });

  it('fresh installs get the neutral bracketed template, not a personal profile', () => {
    const config = readInitialConfig();
    expect(config.scoringCriteria).toContain('[YOUR FIELD]');
    expect(config.scoringCriteria).not.toContain('Astrophysics Domain Interests');
    expect(config.selectedCategories).toEqual(['cs.LG', 'stat.ML']);
  });

  // Regression: SettingsPanel's integer inputs store '' while typing, and the
  // 400ms debounced save can persist that mid-edit state (blur-clamp never
  // runs if the tab closes). Numeric keys must never reload as ''.
  it("integer fields persisted as '' reload as their defaults", () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        config: { ...DEFAULT_CONFIG, maxDeepAnalysis: '', daysBack: '', filterConcurrency: '' },
      })
    );
    const config = readInitialConfig();
    expect(config.maxDeepAnalysis).toBe(DEFAULT_CONFIG.maxDeepAnalysis);
    expect(config.daysBack).toBe(DEFAULT_CONFIG.daysBack);
    expect(config.filterConcurrency).toBe(DEFAULT_CONFIG.filterConcurrency);
  });

  it('valid integer fields pass through normalization unchanged', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ config: { ...DEFAULT_CONFIG, maxDeepAnalysis: 12 } })
    );
    expect(readInitialConfig().maxDeepAnalysis).toBe(12);
  });
});

describe('useAnalyzerPersistence — DEFAULT_CONFIG', () => {
  it('default maxRetries is 4 (5 attempts) for the new exponential-backoff retry ladder', () => {
    expect(DEFAULT_CONFIG.maxRetries).toBe(4);
  });
});

describe('useAnalyzerPersistence — save effect', () => {
  it('does NOT persist heavy fields (allPapers, scoredPapers, full verdicts) to localStorage', async () => {
    vi.useFakeTimers();
    const props = makeProps({
      results: {
        allPapers: [{ id: '1', abstract: 'a'.repeat(1000) }],
        scoredPapers: [{ id: '1', score: 7 }],
        finalRanking: [{ id: '1', finalScore: 8 }],
      },
      filterResults: {
        total: 100,
        yes: [{ id: '1' }, { id: '2' }],
        maybe: [{ id: '3' }],
        no: [{ id: '4' }],
      },
    });
    renderHook(() => useAnalyzerPersistence(props));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
    expect(stored.results.allPapers).toBeUndefined();
    expect(stored.results.scoredPapers).toBeUndefined();
    expect(stored.results.finalRanking).toEqual([{ id: '1', finalScore: 8 }]);
    expect(stored.filterResults.yes).toBeUndefined();
    expect(stored.filterResults.yesCount).toBe(2);
    expect(stored.filterResults.maybeCount).toBe(1);
    expect(stored.filterResults.noCount).toBe(1);
    vi.useRealTimers();
  });

  it('POSTs full payload to /api/sessions (cold tier)', async () => {
    vi.useFakeTimers();
    const props = makeProps({
      results: {
        allPapers: [{ id: '1' }],
        scoredPapers: [{ id: '1' }],
        finalRanking: [],
      },
    });
    renderHook(() => useAnalyzerPersistence(props));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    const postCall = global.fetch.mock.calls.find(
      (call) => call[0] === '/api/sessions' && call[1]?.method === 'POST'
    );
    expect(postCall).toBeDefined();
    const body = JSON.parse(postCall[1].body);
    expect(body.password).toBe('test-pw');
    expect(body.entry.id).toMatch(/^[a-zA-Z0-9_-]+$/);
    expect(body.entry.results.allPapers).toEqual([{ id: '1' }]);
    vi.useRealTimers();
  });

  it('survives QuotaExceededError without crashing (warns instead)', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const err = new DOMException('quota', 'QuotaExceededError');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw err;
    });

    const props = makeProps({
      results: {
        allPapers: [{ id: '1' }],
        scoredPapers: [],
        finalRanking: [],
      },
    });
    renderHook(() => useAnalyzerPersistence(props));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(warn).toHaveBeenCalled();
    expect(warn.mock.calls.some((call) => /quota/i.test(call[0]))).toBe(true);
    vi.useRealTimers();
  });

  it('reuses sessionId across saves so cold writes overwrite in place', async () => {
    vi.useFakeTimers();
    const props = makeProps({
      results: { allPapers: [{ id: '1' }], scoredPapers: [], finalRanking: [] },
    });
    const { rerender } = renderHook((p) => useAnalyzerPersistence(p), { initialProps: props });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    const firstId = JSON.parse(window.localStorage.getItem(STORAGE_KEY)).sessionId;

    rerender(
      makeProps({
        ...props,
        results: { allPapers: [{ id: '1' }, { id: '2' }], scoredPapers: [], finalRanking: [] },
      })
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    const secondId = JSON.parse(window.localStorage.getItem(STORAGE_KEY)).sessionId;
    expect(secondId).toBe(firstId);
    vi.useRealTimers();
  });

  it('skips cold POST when not authenticated', async () => {
    vi.useFakeTimers();
    const props = makeProps({
      isAuthenticated: false,
      password: '',
      results: { allPapers: [{ id: '1' }], scoredPapers: [], finalRanking: [] },
    });
    renderHook(() => useAnalyzerPersistence(props));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    const postCall = global.fetch.mock.calls.find(
      (call) => call[0] === '/api/sessions' && call[1]?.method === 'POST'
    );
    expect(postCall).toBeUndefined();
    vi.useRealTimers();
  });
});

describe('useAnalyzerPersistence — load effect', () => {
  it('restores legacy (full inline) blob without fetching cold tier', async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        config: DEFAULT_CONFIG,
        results: {
          allPapers: [{ id: '1', title: 't' }],
          scoredPapers: [],
          finalRanking: [],
        },
        filterResults: { total: 1, yes: [{ id: '1' }], maybe: [], no: [] },
      })
    );
    const props = makeProps();
    renderHook(() => useAnalyzerPersistence(props));

    await waitFor(() => {
      expect(props.setResults).toHaveBeenCalled();
    });
    expect(props.setResults).toHaveBeenCalledWith(
      expect.objectContaining({ allPapers: [{ id: '1', title: 't' }] })
    );
    // No cold-tier GET because allPapers was inline
    const getCall = global.fetch.mock.calls.find(
      (call) => typeof call[0] === 'string' && call[0].startsWith('/api/sessions/')
    );
    expect(getCall).toBeUndefined();
  });

  it('a blob saved mid test run restores with no test in progress', async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        config: DEFAULT_CONFIG,
        testState: {
          dryRunCompleted: true,
          dryRunInProgress: true,
          minimalTestInProgress: true,
          lastDryRunTime: '2026-10-17T16:39:00.000Z',
        },
      })
    );
    const props = makeProps();
    renderHook(() => useAnalyzerPersistence(props));
    await waitFor(() => expect(props.setTestState).toHaveBeenCalled());
    const restored = props.setTestState.mock.calls.at(-1)[0];
    expect(restored).toMatchObject({
      dryRunCompleted: true,
      dryRunInProgress: false,
      minimalTestInProgress: false,
    });
    expect(restored.lastDryRunTime).toBeInstanceOf(Date);
  });

  it('lazy-loads cold tier when hot blob has sessionId but no allPapers', async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        config: DEFAULT_CONFIG,
        sessionId: 'sess-abc',
        results: { finalRanking: [{ id: '1', finalScore: 8 }] },
        filterResults: { total: 100, yesCount: 5, maybeCount: 3, noCount: 92 },
        password: 'test-pw',
      })
    );
    global.fetch.mockImplementation(async (url) => {
      if (url.startsWith('/api/sessions/sess-abc')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'sess-abc',
            results: {
              allPapers: [{ id: '1' }, { id: '2' }],
              scoredPapers: [{ id: '1', score: 9 }],
              finalRanking: [{ id: '1', finalScore: 8 }],
            },
            filterResults: {
              total: 100,
              yes: [{ id: '1' }],
              maybe: [{ id: '3' }],
              no: [{ id: '4' }],
            },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const props = makeProps();
    renderHook(() => useAnalyzerPersistence(props));

    await waitFor(() => {
      const setResultsArgs = props.setResults.mock.calls.flat();
      const lastCall = setResultsArgs[setResultsArgs.length - 1];
      const resolved = typeof lastCall === 'function' ? lastCall({ finalRanking: [] }) : lastCall;
      expect(resolved.allPapers).toEqual([{ id: '1' }, { id: '2' }]);
    });
  });
});

describe('useAnalyzerPersistence — a hot tier and a session file from different runs', () => {
  const run = (runId, fromDryRun) => ({ runId, runDate: '2026-12-24', fromDryRun });

  /** Loads both tiers and returns the results and filter verdicts on screen. */
  async function reload(hotResults, coldResults) {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ sessionId: 's1', password: 'pw', results: hotResults })
    );
    global.fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ results: coldResults, filterResults: { total: 1, yes: [{ id: 'c' }] } }),
    });
    let results = { allPapers: [], scoredPapers: [], finalRanking: [] };
    let filterResults = {};
    const props = makeProps({
      setResults: (next) => {
        results = typeof next === 'function' ? next(results) : { ...results, ...next };
      },
      setFilterResults: (next) => {
        filterResults = typeof next === 'function' ? next(filterResults) : next;
      },
    });
    renderHook(() => useAnalyzerPersistence(props));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 600));
    });
    return { results, filterResults };
  }
  const sessionPosts = () => global.fetch.mock.calls.filter(([, init]) => init?.method === 'POST');

  it('a ranking from the session file brings its own run, so a dry run stays one', async () => {
    const { results } = await reload(
      { ...run('real', false), finalRanking: [] },
      { ...run('dry', true), scoredPapers: [{ id: 'c' }], finalRanking: [{ id: 'c' }] }
    );
    expect(results).toMatchObject({ ...run('dry', true), finalRanking: [{ id: 'c' }] });
  });

  it('a ranking from the hot tier takes nothing from another run, whose file stays', async () => {
    const { results, filterResults } = await reload(
      { ...run('real', false), finalRanking: [{ id: 'h' }] },
      { ...run('dry', true), scoredPapers: [{ id: 'c' }], finalRanking: [{ id: 'c' }] }
    );
    expect(results).toMatchObject({
      ...run('real', false),
      scoredPapers: [],
      finalRanking: [{ id: 'h' }],
    });
    expect(filterResults.yes ?? []).toEqual([]);
    expect(sessionPosts()).toEqual([]);
  });
});

describe('useAnalyzerPersistence — load effect notebookLM model repair (C4)', () => {
  // notebookLM.model persists OUTSIDE config (hotEntry.notebookLM.model), so
  // the v8→v9 config migration never touches it. The load effect must apply
  // the shared retired-model remap itself, and fall back to the default for
  // IDs the registry no longer knows.
  it("remaps a retired stored notebookLM model ('claude-haiku-3.5' → 'claude-haiku-5.5')", async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        config: DEFAULT_CONFIG,
        notebookLM: { duration: 20, model: 'claude-haiku-3.5', content: null },
      })
    );
    const props = makeProps();
    renderHook(() => useAnalyzerPersistence(props));
    await waitFor(() => {
      expect(props.setNotebookLMModel).toHaveBeenCalledWith('claude-haiku-5.5');
    });
  });

  it('falls back to the default model for unknown junk IDs', async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        config: DEFAULT_CONFIG,
        notebookLM: { duration: 20, model: 'totally-unknown-model', content: null },
      })
    );
    const props = makeProps();
    renderHook(() => useAnalyzerPersistence(props));
    await waitFor(() => {
      expect(props.setNotebookLMModel).toHaveBeenCalledWith(DEFAULT_MODEL_ID);
    });
  });

  it('restores a still-registered model unchanged', async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        config: DEFAULT_CONFIG,
        notebookLM: { duration: 20, model: 'claude-opus-5.6', content: null },
      })
    );
    const props = makeProps();
    renderHook(() => useAnalyzerPersistence(props));
    await waitFor(() => {
      expect(props.setNotebookLMModel).toHaveBeenCalledWith('claude-opus-5.6');
    });
  });
});

describe('useAnalyzerPersistence — reload-time cold-tier clobber guard', () => {
  // Hot blob shape after a refresh: sessionId + finalRanking + password, but
  // NO heavy fields (those live only on disk). Restoring it re-triggers the
  // save effect; the cold POST must wait for the mount-time cold GET to settle
  // or it would overwrite the on-disk heavy data with empty arrays.
  function seedTieredHotBlob() {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        config: DEFAULT_CONFIG,
        sessionId: 'sess-abc',
        results: { finalRanking: [{ id: '1', finalScore: 8 }] },
        filterResults: { total: 100, yesCount: 5, maybeCount: 3, noCount: 92 },
        password: 'test-pw',
      })
    );
  }

  function postCalls() {
    return global.fetch.mock.calls.filter(
      (call) => call[0] === '/api/sessions' && call[1]?.method === 'POST'
    );
  }

  afterEach(() => {
    useAnalyzerStore.setState(initialState());
  });

  it('holds the cold POST while the mount-time cold GET is still in flight', async () => {
    vi.useFakeTimers();
    seedTieredHotBlob();
    // Cold GET never resolves within the test — simulates a slow disk read.
    let releaseCold;
    const coldGate = new Promise((resolve) => {
      releaseCold = resolve;
    });
    global.fetch.mockImplementation(async (url) => {
      if (typeof url === 'string' && url.startsWith('/api/sessions/sess-abc')) {
        await coldGate;
        return { ok: true, status: 200, json: async () => ({ id: 'sess-abc', results: {} }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    // In-memory state mirrors the hot restore: finalRanking + password present,
    // heavy fields EMPTY — exactly the payload that used to clobber disk.
    const props = makeProps({
      results: { allPapers: [], scoredPapers: [], finalRanking: [{ id: '1', finalScore: 8 }] },
    });
    renderHook(() => useAnalyzerPersistence(props));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    // Debounce elapsed, but the cold GET hasn't settled → no POST fired.
    expect(postCalls()).toHaveLength(0);
    // Hot tier still saved normally.
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)).sessionId).toBe('sess-abc');
    releaseCold();
    vi.useRealTimers();
  });

  it('after a FAILED cold GET for an adopted sessionId, skips empty-heavy POSTs but allows real-data saves', async () => {
    vi.useFakeTimers();
    seedTieredHotBlob();
    global.fetch.mockImplementation(async (url, opts) => {
      if (typeof url === 'string' && url.startsWith('/api/sessions/sess-abc') && !opts?.method) {
        // Mount-time cold GET fails — the on-disk file may still hold heavy data.
        return { ok: false, status: 500, json: async () => ({ error: 'boom' }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const emptyHeavyProps = makeProps({
      results: { allPapers: [], scoredPapers: [], finalRanking: [{ id: '1', finalScore: 8 }] },
    });
    const { rerender } = renderHook((p) => useAnalyzerPersistence(p), {
      initialProps: emptyHeavyProps,
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    // Settled (GET failed) but the payload's heavy fields are all empty →
    // POST is skipped so the adopted on-disk file is not clobbered.
    expect(postCalls()).toHaveLength(0);

    // A run produces real heavy data → save proceeds normally.
    rerender(
      makeProps({
        ...emptyHeavyProps,
        results: { allPapers: [{ id: '9' }], scoredPapers: [], finalRanking: [] },
      })
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(postCalls().length).toBeGreaterThan(0);
    const body = JSON.parse(postCalls()[0][1].body);
    expect(body.entry.results.allPapers).toEqual([{ id: '9' }]);
    vi.useRealTimers();
  });

  it('POSTs normally after a SUCCESSFUL cold load settles', async () => {
    vi.useFakeTimers();
    seedTieredHotBlob();
    global.fetch.mockImplementation(async (url, opts) => {
      if (typeof url === 'string' && url.startsWith('/api/sessions/sess-abc') && !opts?.method) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'sess-abc',
            results: { allPapers: [{ id: '1' }], scoredPapers: [], finalRanking: [] },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });

    const props = makeProps({
      results: { allPapers: [], scoredPapers: [], finalRanking: [{ id: '1', finalScore: 8 }] },
    });
    const { rerender } = renderHook((p) => useAnalyzerPersistence(p), { initialProps: props });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    // The merged state lands via setResults in the real app; mirror it here.
    rerender(
      makeProps({
        ...props,
        results: { allPapers: [{ id: '1' }], scoredPapers: [], finalRanking: [] },
      })
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(postCalls().length).toBeGreaterThan(0);
    vi.useRealTimers();
  });

  it('results cleared while the cold GET is in flight stay cleared', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ sessionId: 's1', password: 'pw' }));
    let answer;
    vi.spyOn(global, 'fetch').mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const props = makeProps();
    const { result } = renderHook(() => useAnalyzerPersistence(props));
    result.current.startNewSession();
    await act(async () =>
      answer({ ok: true, status: 200, json: async () => ({ results: { scoredPapers: [{}] } }) })
    );
    expect(props.setResults).not.toHaveBeenCalled();
  });

  it('fresh runs (no stored blob) still save normally — gate settles synchronously on mount', async () => {
    vi.useFakeTimers();
    const props = makeProps({
      results: { allPapers: [{ id: '1' }], scoredPapers: [], finalRanking: [] },
    });
    renderHook(() => useAnalyzerPersistence(props));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(postCalls()).toHaveLength(1);
    vi.useRealTimers();
  });

  it('skips the cold-tier merge once a new run has its papers at GET-resolve time', async () => {
    seedTieredHotBlob();
    let resolvedColdGet = false;
    global.fetch.mockImplementation(async (url) => {
      if (typeof url === 'string' && url.startsWith('/api/sessions/sess-abc')) {
        resolvedColdGet = true;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'sess-abc',
            results: { allPapers: [{ id: 'stale' }], scoredPapers: [], finalRanking: [] },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });
    // A new run fetched its papers before the GET resolved.
    useAnalyzerStore.getState().setResults({ allPapers: [{ id: 'new' }] });

    const props = makeProps();
    renderHook(() => useAnalyzerPersistence(props));

    await waitFor(() => expect(resolvedColdGet).toBe(true));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Hot restore called setResults with the plain parsed object; the cold
    // merge would have called it with an updater FUNCTION. None allowed here.
    const updaterCalls = props.setResults.mock.calls.filter(
      (call) => typeof call[0] === 'function'
    );
    expect(updaterCalls).toHaveLength(0);
  });
});

describe('useAnalyzerPersistence — run log', () => {
  const store = () => useAnalyzerStore.getState();
  const stored = () => JSON.parse(window.localStorage.getItem(STORAGE_KEY));
  const posts = () => global.fetch.mock.calls.filter(([url]) => url === '/api/sessions');

  beforeEach(() => store().resetStore());
  afterEach(() => store().resetStore());

  it('a new line is saved on this computer and posts no session file', async () => {
    const results = { allPapers: [{ id: '1' }], scoredPapers: [], finalRanking: [] };
    const props = makeProps({ results });
    renderHook(() => useAnalyzerPersistence(props));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(stored().runLog.errors).toEqual([]);

    act(() => {
      store().addError('Failed to analyze paper');
      store().addStatus('PDF analysis complete');
      store().addRefusal({ stage: 'pdf', scope: 'Paper one' });
      store().addSkippedDueToRecaptcha({ id: '2', arxivId: '2', title: 'Paper two' });
    });
    await waitFor(() => expect(stored().runLog.errors).toHaveLength(1));
    expect(stored().runLog).toMatchObject({
      errors: [expect.stringMatching(/Failed to analyze paper$/)],
      statusLog: [expect.stringMatching(/PDF analysis complete$/)],
      refusals: [{ stage: 'pdf', scope: 'Paper one' }],
      skippedDueToRecaptcha: [{ id: '2', arxivId: '2', title: 'Paper two' }],
    });
    expect(stored().sessionId).toBeTruthy();
    expect(posts()).toHaveLength(1);
  });

  it('a session post that keeps failing reports it once, although the report is saved too', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    global.fetch.mockResolvedValue({ ok: false, status: 413, json: async () => ({}) });
    const results = { allPapers: [{ id: '1' }], scoredPapers: [], finalRanking: [] };
    const props = makeProps({ results, onColdSaveFailed: store().addError });
    renderHook(() => useAnalyzerPersistence(props));
    await waitFor(() => expect(stored()?.runLog.errors).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(posts()).toHaveLength(1);
    expect(store().processing.errors).toHaveLength(1);
  });

  it('a session saved without a log loads, and leaves the log empty', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ results: { finalRanking: [{ id: '1' }] }, password: 'pw' })
    );
    const props = makeProps();
    renderHook(() => useAnalyzerPersistence(props));
    expect(props.setResults).toHaveBeenCalledWith({ finalRanking: [{ id: '1' }] });
    expect(store()).toMatchObject({
      processing: { errors: [], statusLog: [] },
      refusals: [],
      skippedDueToRecaptcha: [],
    });
  });
});

describe('useAnalyzerPersistence — onColdSessionSaved callback', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers();
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'sess-1', bytesWritten: 0 }),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('invokes onColdSessionSaved with allPapers and timestamp after a successful cold-tier POST', async () => {
    const onColdSessionSaved = vi.fn();
    const allPapers = [{ id: '2605.14205' }, { id: '2605.14210' }];

    const { rerender } = renderHook(
      (props) =>
        useAnalyzerPersistence({
          config: { version: 6 },
          results: { allPapers, scoredPapers: [], finalRanking: [] },
          filterResults: { total: 0, yes: [], maybe: [], no: [] },
          processingTiming: {},
          testState: {},
          podcastDuration: 20,
          notebookLMModel: '',
          notebookLMContent: null,
          password: 'pw',
          isAuthenticated: true,
          setResults: () => {},
          setFilterResults: () => {},
          setProcessingTiming: () => {},
          setTestState: () => {},
          setPodcastDuration: () => {},
          setNotebookLMModel: () => {},
          setNotebookLMContent: () => {},
          setPassword: () => {},
          setIsAuthenticated: () => {},
          onColdSessionSaved,
          ...props,
        }),
      { initialProps: {} }
    );

    // Advance past the 400ms debounce.
    await act(async () => {
      vi.advanceTimersByTime(500);
      // let the fetch promise resolve
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onColdSessionSaved).toHaveBeenCalled();
    const [papersArg, tsArg] = onColdSessionSaved.mock.calls[0];
    expect(papersArg.map((p) => p.id)).toEqual(['2605.14205', '2605.14210']);
    expect(typeof tsArg).toBe('number');
    rerender({});
  });

  it('does not invoke onColdSessionSaved when cold-tier POST fails', async () => {
    const onColdSessionSaved = vi.fn();
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: 'boom' }),
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    renderHook(() =>
      useAnalyzerPersistence({
        config: { version: 6 },
        results: { allPapers: [{ id: '2605.14205' }], scoredPapers: [], finalRanking: [] },
        filterResults: { total: 0, yes: [], maybe: [], no: [] },
        processingTiming: {},
        testState: {},
        podcastDuration: 20,
        notebookLMModel: '',
        notebookLMContent: null,
        password: 'pw',
        isAuthenticated: true,
        setResults: () => {},
        setFilterResults: () => {},
        setProcessingTiming: () => {},
        setTestState: () => {},
        setPodcastDuration: () => {},
        setNotebookLMModel: () => {},
        setNotebookLMContent: () => {},
        setPassword: () => {},
        setIsAuthenticated: () => {},
        onColdSessionSaved,
      })
    );

    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onColdSessionSaved).not.toHaveBeenCalled();
  });
});

describe('useAnalyzerPersistence — cold-save retry + warning', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('fails fast (exactly one POST, no retries) on a non-retryable 413 and still warns', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // 413 Payload Too Large: an oversized body can't shrink on retry, so the
    // helper must give up immediately rather than burn the backoff ladder.
    const failingFetch = vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 413,
      json: async () => ({ error: 'payload too large' }),
    });
    const onColdSaveFailed = vi.fn();

    const props = makeProps({
      results: { allPapers: [{ id: '1' }], scoredPapers: [], finalRanking: [] },
      onColdSaveFailed,
    });
    renderHook(() => useAnalyzerPersistence(props));

    // Advance past the 400ms debounce, then drain any (non-)backoff. A
    // fail-fast path makes a single POST and never schedules a backoff timer.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
      await vi.advanceTimersByTimeAsync(2000);
    });

    const postCalls = failingFetch.mock.calls.filter(
      (call) => call[0] === '/api/sessions' && call[1]?.method === 'POST'
    );
    // Exactly ONE attempt — no retries on a permanent client error.
    expect(postCalls.length).toBe(1);
    expect(onColdSaveFailed).toHaveBeenCalledTimes(1);
    expect(onColdSaveFailed.mock.calls[0][0]).toMatch(/could not be saved|lost if you refresh/i);
    vi.useRealTimers();
  });

  it('retries up to the cap and fires onColdSaveFailed on a persistent transient (500) failure', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // 500 is transient/retryable; the full ladder (3 attempts) must run before
    // surfacing the warning.
    const failingFetch = vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: 'internal error' }),
    });
    const onColdSaveFailed = vi.fn();

    const props = makeProps({
      results: { allPapers: [{ id: '1' }], scoredPapers: [], finalRanking: [] },
      onColdSaveFailed,
    });
    renderHook(() => useAnalyzerPersistence(props));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
      await vi.advanceTimersByTimeAsync(2000);
    });

    const postCalls = failingFetch.mock.calls.filter(
      (call) => call[0] === '/api/sessions' && call[1]?.method === 'POST'
    );
    // 3 attempts (COLD_SAVE_MAX_ATTEMPTS) for a retryable status.
    expect(postCalls.length).toBe(3);
    expect(onColdSaveFailed).toHaveBeenCalledTimes(1);
    expect(onColdSaveFailed.mock.calls[0][0]).toMatch(/could not be saved|lost if you refresh/i);
    vi.useRealTimers();
  });

  const withScored = (n) =>
    makeProps({
      results: {
        allPapers: [],
        scoredPapers: Array.from({ length: n }, (_, i) => ({ id: String(i) })),
        finalRanking: [],
      },
    });

  it('an older save never lands after a newer one', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let onDisk = null;
    let failNext = true;
    vi.spyOn(global, 'fetch').mockImplementation(async (url, opts) => {
      if (failNext) {
        failNext = false;
        return { ok: false, status: 503, json: async () => ({}) };
      }
      onDisk = JSON.parse(opts.body).entry.results.scoredPapers.length;
      return { ok: true, status: 200, json: async () => ({}) };
    });
    const { rerender } = renderHook((props) => useAnalyzerPersistence(props), {
      initialProps: withScored(1),
    });
    // The first save fails at 400 ms and would be retried at 900 ms.
    await act(async () => vi.advanceTimersByTimeAsync(410));
    rerender(withScored(5));
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(onDisk).toBe(5);
    vi.useRealTimers();
  });

  it('a request that never settles does not hold up the next save for good', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let onDisk = null;
    let hang = true;
    vi.spyOn(global, 'fetch').mockImplementation(async (url, opts) => {
      if (hang) {
        hang = false;
        return new Promise((_, reject) => {
          opts.signal?.addEventListener('abort', () => reject(opts.signal.reason));
        });
      }
      onDisk = JSON.parse(opts.body).entry.results.scoredPapers.length;
      return { ok: true, status: 200, json: async () => ({}) };
    });
    const { rerender } = renderHook((props) => useAnalyzerPersistence(props), {
      initialProps: withScored(1),
    });
    await act(async () => vi.advanceTimersByTimeAsync(410));
    rerender(withScored(5));
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(onDisk).toBe(5);
    vi.useRealTimers();
  });

  it('does NOT fire onColdSaveFailed when a retry eventually succeeds', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let attempt = 0;
    vi.spyOn(global, 'fetch').mockImplementation(async (url, opts) => {
      if (url === '/api/sessions' && opts?.method === 'POST') {
        attempt += 1;
        if (attempt < 2) {
          return { ok: false, status: 503, json: async () => ({ error: 'busy' }) };
        }
        return { ok: true, status: 200, json: async () => ({ id: 'sess-x' }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });
    const onColdSaveFailed = vi.fn();

    const props = makeProps({
      results: { allPapers: [{ id: '1' }], scoredPapers: [], finalRanking: [] },
      onColdSaveFailed,
    });
    renderHook(() => useAnalyzerPersistence(props));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(attempt).toBe(2);
    expect(onColdSaveFailed).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('migrateLegacyConfig — v7 → v8', () => {
  it('adds pauseBeforeDeepAnalysis: true for v7 configs', () => {
    const v7Config = {
      version: 7,
      pauseAfterFilter: true,
      pauseBeforeBriefing: true,
      removeDuplicates: true,
    };
    const result = migrateLegacyConfig(v7Config);
    expect(result.pauseBeforeDeepAnalysis).toBe(true);
    // Migrations chain: v7 configs land on the current version.
    expect(result.version).toBe(DEFAULT_CONFIG.version);
  });
  it('preserves existing pauseBeforeDeepAnalysis if already set', () => {
    const config = { version: 7, pauseBeforeDeepAnalysis: false };
    const result = migrateLegacyConfig(config);
    expect(result.pauseBeforeDeepAnalysis).toBe(false);
  });
});

describe('migrateLegacyConfig — retired-model remaps (v8 → v9 → v10)', () => {
  it('remaps the 2026-07 removals straight to current models', () => {
    const v8Config = {
      version: 8,
      filterModel: 'claude-haiku-3.5',
      scoringModel: 'claude-sonnet-4.5',
      postProcessingModel: 'claude-opus-4.5',
      pdfModel: 'claude-opus-4.1',
      briefingModel: 'claude-opus-4.5',
      quickSummaryModel: 'claude-haiku-3.5',
      notebookLMModel: 'claude-sonnet-4.5',
    };
    const result = migrateLegacyConfig(v8Config);
    expect(result.version).toBe(DEFAULT_CONFIG.version);
    expect(result.filterModel).toBe('claude-haiku-5.5');
    expect(result.scoringModel).toBe('claude-sonnet-5.6');
    expect(result.postProcessingModel).toBe('claude-opus-5.5');
    expect(result.pdfModel).toBe('claude-opus-5.5');
    expect(result.briefingModel).toBe('claude-opus-5.5');
    expect(result.quickSummaryModel).toBe('claude-haiku-5.5');
    expect(result.notebookLMModel).toBe('claude-sonnet-5.6');
  });

  it('remaps the 2026-10 removals across every model slot, including the refusal fallback', () => {
    const v9Config = {
      version: 9,
      filterModel: 'gpt-5.4-nano',
      scoringModel: 'gemini-3.5-flash',
      postProcessingModel: 'gpt-5.4-mini',
      pdfModel: 'claude-opus-4.8',
      briefingModel: 'gemini-3.1-pro',
      quickSummaryModel: 'gemini-3-flash',
      notebookLMModel: 'claude-sonnet-4.6',
      refusalFallbackModel: 'gpt-5.4',
    };
    const result = migrateLegacyConfig(v9Config);
    expect(result.version).toBe(DEFAULT_CONFIG.version);
    expect(result).toMatchObject({
      filterModel: 'gpt-6-luna',
      scoringModel: 'gemini-helium',
      postProcessingModel: 'gpt-6-luna',
      pdfModel: 'claude-opus-5.5',
      briefingModel: 'gemini-4-neon',
      quickSummaryModel: 'gemini-helium',
      notebookLMModel: 'claude-sonnet-5.6',
      refusalFallbackModel: 'gpt-6.2-sol',
    });
  });

  it('remaps the 2026-12 removals, keeping zero-retention orgs off Opus 5.6', () => {
    const v11Config = {
      version: 11,
      filterModel: 'gemini-2.5-flash',
      scoringModel: 'gemini-2.5-pro',
      postProcessingModel: 'claude-sonnet-5',
      pdfModel: 'claude-opus-5',
      briefingModel: 'gemini-4-argon',
      quickSummaryModel: 'gpt-5.6-sol',
      notebookLMModel: 'claude-fable-5',
      refusalFallbackModel: 'gpt-6-astra',
    };
    expect(migrateLegacyConfig(v11Config)).toMatchObject({
      version: DEFAULT_CONFIG.version,
      filterModel: 'gemini-helium',
      scoringModel: 'gemini-helium',
      postProcessingModel: 'claude-sonnet-5.6',
      pdfModel: 'claude-opus-5.5',
      briefingModel: 'gemini-4-carbon',
      quickSummaryModel: 'gpt-6.2-sol',
      notebookLMModel: 'claude-fable-5.2',
      refusalFallbackModel: 'gpt-6.3-astra',
    });
  });

  it('remaps ids that the pre-v3 config shapes carry into the current slots', () => {
    expect(
      migrateLegacyConfig({
        version: 2,
        screeningModel: 'gemini-2.5-flash',
        deepAnalysisModel: 'gemini-2.5-pro',
      })
    ).toMatchObject({
      filterModel: DEFAULT_CONFIG.filterModel,
      scoringModel: 'gemini-helium',
      pdfModel: 'gemini-helium',
    });
    expect(migrateLegacyConfig({ version: 2, selectedModel: 'claude-opus-5' })).toMatchObject({
      scoringModel: DEFAULT_CONFIG.scoringModel,
      pdfModel: 'claude-opus-5.5',
    });
  });

  it('repairs a removed or empty model that was saved under the current version', () => {
    const { version } = DEFAULT_CONFIG;
    const config = { version, scoringModel: 'gemini-3.6-flash', pdfModel: null };
    expect(migrateLegacyConfig(config)).toEqual({
      version,
      scoringModel: 'gemini-helium',
      pdfModel: DEFAULT_CONFIG.pdfModel,
    });
  });

  it('resets a slot whose model was never registered to its default', () => {
    const config = { version: 7, filterModel: 'gpt-4o-mini', refusalFallbackModel: 'gpt-4o' };
    expect(migrateLegacyConfig(config)).toMatchObject({
      filterModel: DEFAULT_CONFIG.filterModel,
      refusalFallbackModel: '',
    });
  });

  it('fills the PDF slot when the two-model shape had no deep-analysis model', () => {
    expect(migrateLegacyConfig({ version: 2, screeningModel: 'gpt-5' }).pdfModel).toBe(
      DEFAULT_CONFIG.pdfModel
    );
  });

  it('keeps the profile and categories of a config from before v2, and nothing else', () => {
    const own = { scoringCriteria: 'I study dust.', selectedCategories: ['astro-ph.GA'] };
    const version = DEFAULT_CONFIG.version;
    expect(migrateLegacyConfig({ version: 1, ...own, filterModel: 'gpt-4o' })).toEqual({
      version,
      ...own,
    });
    expect(migrateLegacyConfig({ categories: 'cs.LG, cs.CL' })).toEqual({
      version,
      selectedCategories: ['cs.LG', 'cs.CL'],
    });
    expect(migrateLegacyConfig({ scoringCriteria: '', selectedCategories: [] })).toEqual({
      version,
    });
  });

  it('moves the previous Google defaults, and every other Flash model, to Helium', () => {
    const v11Config = {
      version: 11,
      filterModel: 'gemini-3.5-flash-lite',
      scoringModel: 'gemini-3.6-flash',
      postProcessingModel: 'gemini-3.8-flash',
      pdfModel: 'gemini-3.6-flash',
      briefingModel: 'gemini-3.6-flash',
      quickSummaryModel: 'gemini-3.1-flash-lite',
      refusalFallbackModel: 'gemini-2.5-flash-lite',
    };
    const { version: _version, ...slots } = migrateLegacyConfig(v11Config);
    expect(new Set(Object.values(slots))).toEqual(new Set(['gemini-helium']));
  });

  it('leaves still-registered model selections untouched', () => {
    const v9Config = {
      version: 9,
      filterModel: 'gpt-6-luna',
      scoringModel: 'gemini-4-hydrogen',
      postProcessingModel: 'claude-sonnet-5.6',
      pdfModel: 'claude-opus-5.5',
      briefingModel: 'gemini-4-neon',
      quickSummaryModel: 'claude-haiku-5.5',
      refusalFallbackModel: '',
    };
    const result = migrateLegacyConfig({ ...v9Config });
    expect(result).toMatchObject({ ...v9Config, version: DEFAULT_CONFIG.version });
  });

  it('v10 → v11 turns automatic proposals on, keeping an explicit off', () => {
    expect(migrateLegacyConfig({ version: 10 }).autoProposals).toBe(true);
    expect(migrateLegacyConfig({ version: 10, autoProposals: false }).autoProposals).toBe(false);
    expect(DEFAULT_CONFIG.autoProposals).toBe(true);
  });

  it('keeps a model that .env.local names, whether or not it is still named there', () => {
    const named = { filterModel: 'own-server/qwen3.8:27b', pdfModel: 'openrouter/z-ai/glm-5.4' };
    expect(migrateLegacyConfig({ version: 12, ...named })).toMatchObject(named);
    // The prefix alone names no model.
    expect(migrateLegacyConfig({ version: 12, pdfModel: 'own-server/' }).pdfModel).toBe(
      DEFAULT_CONFIG.pdfModel
    );
  });

  it('chains from older versions through the remap (v7 with a retired model)', () => {
    const v7Config = { version: 7, pdfModel: 'claude-opus-4.1' };
    const result = migrateLegacyConfig(v7Config);
    expect(result.version).toBe(DEFAULT_CONFIG.version);
    expect(result.pauseBeforeDeepAnalysis).toBe(true);
    expect(result.pdfModel).toBe('claude-opus-5.5');
  });
});

describe('DEFAULT_CONFIG', () => {
  it('includes pauseBeforeDeepAnalysis: true', () => {
    expect(DEFAULT_CONFIG.pauseBeforeDeepAnalysis).toBe(true);
  });

  it('uses Helium in every model slot, and carries no podcast slot', () => {
    expect(DEFAULT_CONFIG.version).toBe(12);
    for (const slot of [
      'filterModel',
      'scoringModel',
      'postProcessingModel',
      'pdfModel',
      'quickSummaryModel',
      'briefingModel',
    ]) {
      expect(DEFAULT_CONFIG[slot], slot).toBe('gemini-helium');
    }
    // It persists with the podcast settings; a copy here would be ignored.
    expect(DEFAULT_CONFIG).not.toHaveProperty('notebookLMModel');
  });
});
