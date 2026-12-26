import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useBriefing, fitHotIndex } from '../../../hooks/useBriefing.js';

beforeEach(() => {
  window.localStorage.clear();
  // saveBriefing now POSTs to /api/briefings. Tests that don't care about
  // the disk tier just need a no-op fetch; describe blocks that care override
  // this per-test.
  vi.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ id: 'x', bytesWritten: 0 }),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const makeBriefing = (summary = 'Test') => ({
  executiveSummary: summary,
  themes: [],
  papers: [{ arxivId: '2504.01234', title: 't', score: 8 }],
  debates: [],
  longitudinal: [],
  proactiveQuestions: [],
});

describe('useBriefing', () => {
  it('starts with no current briefing', () => {
    const { result } = renderHook(() => useBriefing());
    expect(result.current.current).toBeNull();
    expect(result.current.history).toEqual([]);
  });

  it('accepts a password argument without throwing', () => {
    const { result } = renderHook(() => useBriefing({ password: 'test-pw' }));
    expect(result.current.current).toBeNull();
  });

  it('sets the current briefing and appends to history', () => {
    const { result } = renderHook(() => useBriefing());
    const briefing = makeBriefing();
    act(() => {
      result.current.saveBriefing('2026-04-13', briefing);
    });
    expect(result.current.current.date).toBe('2026-04-13');
    expect(result.current.current.briefing.executiveSummary).toBe('Test');
    expect(result.current.history.some((b) => b.date === '2026-04-13')).toBe(true);
  });

  it('creates entries with id, timestamp, and archived: false', () => {
    const { result } = renderHook(() => useBriefing());
    const briefing = makeBriefing();
    act(() => {
      result.current.saveBriefing('2026-04-13', briefing);
    });
    const entry = result.current.current;
    expect(entry.id).toBeDefined();
    expect(typeof entry.id).toBe('string');
    expect(entry.id.length).toBeGreaterThan(0);
    expect(typeof entry.timestamp).toBe('number');
    expect(entry.timestamp).toBeGreaterThan(0);
    expect(entry.archived).toBe(false);
  });

  it('saveBriefing returns the new entry id', async () => {
    const { result } = renderHook(() => useBriefing());
    let returnedId;
    await act(async () => {
      returnedId = await result.current.saveBriefing('2026-04-13', makeBriefing());
    });
    expect(returnedId).toBe(result.current.current.id);
  });

  it('multiple saves on the same date create separate entries', async () => {
    const { result } = renderHook(() => useBriefing());
    await act(async () => {
      await result.current.saveBriefing('2026-04-13', makeBriefing('First'));
      await result.current.saveBriefing('2026-04-13', makeBriefing('Second'));
    });
    const entriesForDate = result.current.history.filter((b) => b.date === '2026-04-13');
    expect(entriesForDate).toHaveLength(2);
    expect(entriesForDate[0].id).not.toBe(entriesForDate[1].id);
    // Most recent should be first
    expect(entriesForDate[0].briefing.executiveSummary).toBe('Second');
    expect(entriesForDate[1].briefing.executiveSummary).toBe('First');
  });

  it('does not cap history at 90 entries (the old count cap deleted real briefings)', async () => {
    const { result } = renderHook(() => useBriefing());
    const empty = makeBriefing('x');
    await act(async () => {
      for (let i = 0; i < 100; i++) {
        const d = new Date(Date.UTC(2025, 0, 1));
        d.setUTCDate(d.getUTCDate() + i);
        const iso = d.toISOString().slice(0, 10);
        await result.current.saveBriefing(iso, empty);
      }
    });
    expect(result.current.history.length).toBe(100);
    expect(JSON.parse(window.localStorage.getItem('aparture-briefing-index'))).toHaveLength(100);
  });

  it('flags dry-run and minimal-test briefings as test runs in the index', async () => {
    const { result } = renderHook(() => useBriefing());
    await act(async () => {
      await result.current.saveBriefing('2026-04-13', makeBriefing('real'), { testMode: false });
      await result.current.saveBriefing('2026-04-13', makeBriefing('dry'), { testMode: true });
      await result.current.saveBriefing('2026-04-13', makeBriefing('min'), {
        testMode: false,
        minimalTest: true,
      });
    });
    const bySummary = Object.fromEntries(
      result.current.history.map((e) => [e.briefing.executiveSummary, e.testRun === true])
    );
    expect(bySummary).toEqual({ real: false, dry: true, min: true });
  });

  it('persists generationMetadata on each saved entry', async () => {
    const { result } = renderHook(() => useBriefing());
    const briefing = makeBriefing();
    const metadata = {
      profileSnapshot: 'my research interests...',
      filterModel: 'gemini-2.5-flash-lite',
      scoringModel: 'gemini-3-flash',
      pdfModel: 'gemini-3.1-pro',
      briefingModel: 'claude-opus-4.6',
      categories: ['cs.AI', 'cs.LG'],
      filterVerdictCounts: { yes: 10, maybe: 5, no: 2 },
      feedbackCutoff: 1700000000000,
      briefingRetryOnYes: true,
      briefingRetryOnMaybe: false,
      pauseAfterFilter: true,
      timestamp: '2026-04-15T10:00:00.000Z',
    };
    await act(async () => {
      await result.current.saveBriefing('2026-04-15', briefing, metadata);
    });
    expect(result.current.current.generationMetadata).toEqual(metadata);
    // History is index-only: generationMetadata lives on current + on disk.
    expect(result.current.history[0].generationMetadata).toBeUndefined();
  });

  it('saveBriefing without metadata arg omits the field from the stored entry', async () => {
    const { result } = renderHook(() => useBriefing());
    await act(async () => {
      await result.current.saveBriefing('2026-04-11', makeBriefing('no-metadata'));
    });
    expect(result.current.current.date).toBe('2026-04-11');
    expect(result.current.current.generationMetadata).toBeUndefined();
  });

  // --- deleteBriefing ---

  it('deleteBriefing removes an entry by id', async () => {
    const { result } = renderHook(() => useBriefing());
    let id1, id2;
    await act(async () => {
      id1 = await result.current.saveBriefing('2026-04-10', makeBriefing('A'));
      id2 = await result.current.saveBriefing('2026-04-11', makeBriefing('B'));
    });
    expect(result.current.history).toHaveLength(2);
    await act(async () => {
      await result.current.deleteBriefing(id1);
    });
    expect(result.current.history).toHaveLength(1);
    expect(result.current.history[0].id).toBe(id2);
  });

  it('deleteBriefing clears current if the deleted entry is current', async () => {
    const { result } = renderHook(() => useBriefing());
    let id;
    await act(async () => {
      id = await result.current.saveBriefing('2026-04-10', makeBriefing('A'));
    });
    expect(result.current.current).not.toBeNull();
    await act(async () => {
      await result.current.deleteBriefing(id);
    });
    expect(result.current.current).toBeNull();
  });

  it('deleteBriefing does not clear current if a different entry is deleted', async () => {
    const { result } = renderHook(() => useBriefing());
    let id1;
    await act(async () => {
      id1 = await result.current.saveBriefing('2026-04-10', makeBriefing('A'));
      await result.current.saveBriefing('2026-04-11', makeBriefing('B'));
    });
    // current is now B
    expect(result.current.current.briefing.executiveSummary).toBe('B');
    await act(async () => {
      await result.current.deleteBriefing(id1);
    });
    expect(result.current.current).not.toBeNull();
    expect(result.current.current.briefing.executiveSummary).toBe('B');
  });

  it('deleting the last briefing is saved, so it does not return on reload', async () => {
    const { result, unmount } = renderHook(() => useBriefing());
    await act(async () => {
      await result.current.saveBriefing('2026-04-16', makeBriefing('only'));
    });
    await act(async () => result.current.deleteBriefing(result.current.current.id));
    unmount();
    expect(renderHook(() => useBriefing()).result.current.history).toEqual([]);
  });

  describe('while the first save to disk is still under way', () => {
    // Each POST waits for answer(ok); requests lists "METHOD body" of all.
    let requests;
    let answer;
    const storedUnsaved = () => JSON.parse(localStorage.getItem('aparture-briefings-unsaved'));

    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      requests = [];
      vi.spyOn(global, 'fetch').mockImplementation(async (url, init = {}) => {
        requests.push({ method: init.method ?? 'GET', body: init.body });
        const ok =
          init.method === 'POST' ? await new Promise((resolve) => (answer = resolve)) : true;
        return { ok, status: ok ? 200 : 500, json: async () => ({}) };
      });
    });
    afterEach(() => vi.useRealTimers());

    const startSave = async () => {
      const view = renderHook(() => useBriefing());
      await act(async () => {
        view.result.current.saveBriefing('2026-04-16', makeBriefing('text'));
      });
      return view;
    };
    const respond = (ok) =>
      act(async () => {
        answer(ok);
        await vi.advanceTimersByTimeAsync(2000);
      });
    const methods = () => requests.map((r) => r.method);

    it('a closed tab keeps the briefing, and the reader hears of it on the next load', async () => {
      const { result, unmount } = await startSave();
      expect(result.current.unsaved).toEqual([]);
      unmount();
      const reopened = renderHook(() => useBriefing()).result;
      expect(reopened.current.unsaved.map((b) => b.briefing.executiveSummary)).toEqual(['text']);
    });

    it('is announced once every attempt has failed', async () => {
      const { result } = await startSave();
      await respond(false);
      await respond(false);
      expect(result.current.unsaved).toEqual([]);
      await respond(false);
      expect(result.current.unsaved).toHaveLength(1);
    });

    it('archiving reaches the unsaved copy and the file', async () => {
      const { result } = await startSave();
      await act(async () => result.current.toggleArchive(result.current.current.id));
      expect(storedUnsaved()[0].archived).toBe(true);
      await respond(true);
      expect(methods()).toEqual(['POST', 'PATCH', 'PATCH']);
      expect(JSON.parse(requests[2].body).patch).toEqual({ archived: true });
      expect(storedUnsaved()).toEqual([]);
    });

    it.each([
      ['a failed attempt is not repeated', false, ['POST', 'DELETE']],
      ['a file written after the deletion is deleted too', true, ['POST', 'DELETE', 'DELETE']],
    ])('deleting leaves nothing behind: %s', async (_, ok, expected) => {
      const { result } = await startSave();
      await act(async () => result.current.deleteBriefing(result.current.current.id));
      expect(storedUnsaved()).toEqual([]);
      await respond(ok);
      expect(methods()).toEqual(expected);
      expect(storedUnsaved()).toEqual([]);
    });

    it('a briefing deleted while another is retried does not come back', async () => {
      const entry = (id) => ({ id, date: '2026-04-16', timestamp: 1, archived: false });
      localStorage.setItem('aparture-briefings-unsaved', JSON.stringify([entry('a'), entry('b')]));
      const { result } = renderHook(() => useBriefing());
      await act(async () => void result.current.retryUnsaved());
      await act(async () => result.current.deleteBriefing('b'));
      await respond(true);
      expect(methods()).toEqual(['POST', 'DELETE']);
      expect(storedUnsaved()).toEqual([]);
    });
  });

  it('deleteBriefing persists to localStorage', async () => {
    const { result } = renderHook(() => useBriefing());
    let id;
    await act(async () => {
      id = await result.current.saveBriefing('2026-04-10', makeBriefing('A'));
      await result.current.saveBriefing('2026-04-11', makeBriefing('B'));
    });
    await act(async () => {
      await result.current.deleteBriefing(id);
    });
    const stored = JSON.parse(window.localStorage.getItem('aparture-briefing-index'));
    expect(stored).toHaveLength(1);
    expect(stored[0].briefing.executiveSummary).toBe('B');
  });

  // --- toggleArchive ---

  it('toggleArchive flips the archived flag', async () => {
    const { result } = renderHook(() => useBriefing());
    let id;
    await act(async () => {
      id = await result.current.saveBriefing('2026-04-10', makeBriefing('A'));
    });
    expect(result.current.history[0].archived).toBe(false);
    await act(async () => {
      await result.current.toggleArchive(id);
    });
    expect(result.current.history[0].archived).toBe(true);
    await act(async () => {
      await result.current.toggleArchive(id);
    });
    expect(result.current.history[0].archived).toBe(false);
  });

  it('toggleArchive persists to localStorage', async () => {
    const { result } = renderHook(() => useBriefing());
    let id;
    await act(async () => {
      id = await result.current.saveBriefing('2026-04-10', makeBriefing('A'));
    });
    await act(async () => {
      await result.current.toggleArchive(id);
    });
    const stored = JSON.parse(window.localStorage.getItem('aparture-briefing-index'));
    expect(stored[0].archived).toBe(true);
  });

  // --- quickSummariesById / fullReportsById persistence ---

  it('persists quickSummariesById and fullReportsById when provided', async () => {
    const { result } = renderHook(() => useBriefing());
    const briefing = makeBriefing();
    const quick = { '2504.01234': 'A quick summary' };
    const full = { '2504.01234': 'Full detailed report...' };
    await act(async () => {
      await result.current.saveBriefing('2026-04-16', briefing, null, {
        quickSummariesById: quick,
        fullReportsById: full,
      });
    });
    expect(result.current.current.quickSummariesById).toEqual(quick);
    expect(result.current.current.fullReportsById).toEqual(full);
    // History is index-only: heavy fields live on current + on disk (Task 9+).
    expect(result.current.history[0].quickSummariesById).toBeUndefined();
    expect(result.current.history[0].fullReportsById).toBeUndefined();
  });

  it('omits quickSummariesById/fullReportsById when not provided', async () => {
    const { result } = renderHook(() => useBriefing());
    await act(async () => {
      await result.current.saveBriefing('2026-04-16', makeBriefing());
    });
    expect(result.current.current.quickSummariesById).toBeUndefined();
    expect(result.current.current.fullReportsById).toBeUndefined();
  });

  it('persists pipelineArchive when provided', async () => {
    const { result } = renderHook(() => useBriefing());
    const archive = {
      filterResults: { yes: [{ arxivId: '2504.01234' }], maybe: [], no: [], total: 1 },
      scoredPapers: [{ arxivId: '2504.01234', relevanceScore: 8.5 }],
      finalRanking: [{ arxivId: '2504.01234', score: 9.0 }],
    };
    await act(async () => {
      await result.current.saveBriefing('2026-04-16', makeBriefing(), null, {
        pipelineArchive: archive,
      });
    });
    expect(result.current.current.pipelineArchive).toEqual(archive);
    // History is index-only: pipelineArchive lives on current + on disk (Task 9+).
    expect(result.current.history[0].pipelineArchive).toBeUndefined();
  });

  // --- Back-compat / migration ---

  it('tolerates legacy-shape entries in the index key and migrates them', () => {
    // Legacy entries (no id/timestamp/archived) in the new index key should
    // still be migrated by readStoredHistory. Migration from the OLD
    // 'aparture-briefing-history' key to the new 'aparture-briefing-index'
    // key + filesystem is tested separately (Task 12).
    window.localStorage.setItem(
      'aparture-briefing-index',
      JSON.stringify([
        {
          date: '2026-04-10',
          briefing: {
            executiveSummary: 'legacy',
            themes: [],
            papers: [],
            debates: [],
            longitudinal: [],
            proactiveQuestions: [],
          },
        },
      ])
    );
    const { result } = renderHook(() => useBriefing());
    expect(result.current.history).toHaveLength(1);
    const entry = result.current.history[0];
    expect(entry.date).toBe('2026-04-10');
    expect(entry.id).toBe('legacy-2026-04-10');
    expect(typeof entry.timestamp).toBe('number');
    expect(entry.timestamp).toBeGreaterThan(0);
    expect(entry.archived).toBe(false);
  });

  it('migrates legacy current entry on read', () => {
    window.localStorage.setItem(
      'aparture-briefing-current',
      JSON.stringify({
        date: '2026-04-10',
        briefing: { executiveSummary: 'legacy-current' },
      })
    );
    const { result } = renderHook(() => useBriefing());
    expect(result.current.current.id).toBe('legacy-2026-04-10');
    expect(result.current.current.archived).toBe(false);
    expect(typeof result.current.current.timestamp).toBe('number');
  });

  it('does not re-migrate entries that already have all fields', () => {
    const existing = {
      id: 'my-uuid',
      date: '2026-04-10',
      timestamp: 1700000000000,
      briefing: { executiveSummary: 'already migrated' },
      archived: true,
    };
    window.localStorage.setItem('aparture-briefing-index', JSON.stringify([existing]));
    const { result } = renderHook(() => useBriefing());
    const entry = result.current.history[0];
    expect(entry.id).toBe('my-uuid');
    expect(entry.timestamp).toBe(1700000000000);
    expect(entry.archived).toBe(true);
  });

  // --- Quota handling ---

  describe('localStorage quota handling', () => {
    let setItemSpy;
    let warnSpy;
    let throwOnKeys;
    let realSetItem;

    beforeEach(() => {
      throwOnKeys = new Set();
      warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      realSetItem = window.Storage.prototype.setItem;
      setItemSpy = vi
        .spyOn(window.Storage.prototype, 'setItem')
        .mockImplementation(function (key, value) {
          if (throwOnKeys.has(key)) {
            const err = new Error('mock quota');
            err.name = 'QuotaExceededError';
            throw err;
          }
          return realSetItem.call(this, key, value);
        });
    });

    afterEach(() => {
      setItemSpy.mockRestore();
      warnSpy.mockRestore();
    });

    it('saveBriefing does not throw when HISTORY_KEY quota is exceeded', async () => {
      throwOnKeys.add('aparture-briefing-index');
      const { result } = renderHook(() => useBriefing());
      await expect(
        act(async () => {
          await result.current.saveBriefing('2026-04-16', makeBriefing('quota'));
        })
      ).resolves.not.toThrow();
      // In-memory state still reflects the save
      expect(result.current.current.date).toBe('2026-04-16');
      expect(result.current.history).toHaveLength(1);
      // Warning was logged
      expect(warnSpy).toHaveBeenCalled();
    });

    it('saveBriefing does not throw when CURRENT_KEY quota is exceeded', async () => {
      throwOnKeys.add('aparture-briefing-current');
      const { result } = renderHook(() => useBriefing());
      await expect(
        act(async () => {
          await result.current.saveBriefing('2026-04-16', makeBriefing('quota'));
        })
      ).resolves.not.toThrow();
      expect(result.current.current.date).toBe('2026-04-16');
      expect(warnSpy).toHaveBeenCalled();
    });

    it('persists a stripped entry when the full entry hits quota', async () => {
      const { result } = renderHook(() => useBriefing());
      const heavy = {
        pipelineArchive: { scoredPapers: [{ a: 1 }] },
        quickSummariesById: { '2504.01': 'summary' },
        fullReportsById: { '2504.01': 'report' },
      };
      // First setItem call fails (full entry). The second call (stripped)
      // succeeds because the heavy fields are gone.
      let callCount = 0;
      setItemSpy.mockImplementation(function (key, value) {
        if (key === 'aparture-briefing-current' || key === 'aparture-briefing-index') {
          callCount++;
          // Heavy entries contain pipelineArchive/fullReports; strip succeeds.
          if (value.includes('pipelineArchive') || value.includes('fullReportsById')) {
            const err = new Error('mock quota');
            err.name = 'QuotaExceededError';
            throw err;
          }
        }
        return realSetItem.call(this, key, value);
      });

      await act(async () => {
        await result.current.saveBriefing('2026-04-16', makeBriefing('strip'), null, heavy);
      });
      // In-memory still has the heavy fields
      expect(result.current.current.pipelineArchive).toBeDefined();
      // Storage has the stripped version
      const storedCurrent = JSON.parse(window.localStorage.getItem('aparture-briefing-current'));
      expect(storedCurrent.pipelineArchive).toBeUndefined();
      expect(storedCurrent.fullReportsById).toBeUndefined();
      expect(storedCurrent.briefing.executiveSummary).toBe('strip');
      expect(callCount).toBeGreaterThan(2); // full attempt + stripped retry for both keys
    });

    it('unsaved briefings lose their heavy fields oldest first, and only as many as needed', async () => {
      vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: false,
        status: 413,
        json: async () => ({}),
      });
      setItemSpy.mockImplementation(function (key, value) {
        if (key === 'aparture-briefings-unsaved' && value.split('fullReportsById').length > 3) {
          throw new DOMException('full', 'QuotaExceededError');
        }
        return realSetItem.call(this, key, value);
      });
      const { result } = renderHook(() => useBriefing());
      for (const day of ['14', '15', '16']) {
        await act(async () => {
          await result.current.saveBriefing(`2026-04-${day}`, makeBriefing(), null, {
            fullReportsById: { a: 'report' },
          });
        });
      }
      const stored = JSON.parse(localStorage.getItem('aparture-briefings-unsaved'));
      expect(stored.map((b) => [b.date, 'fullReportsById' in b])).toEqual([
        ['2026-04-16', true],
        ['2026-04-15', true],
        ['2026-04-14', false],
      ]);
    });

    it('re-throws non-quota errors', async () => {
      setItemSpy.mockImplementation(() => {
        const err = new Error('permission denied');
        err.name = 'SecurityError';
        throw err;
      });
      const { result } = renderHook(() => useBriefing());
      await expect(
        act(async () => {
          await result.current.saveBriefing('2026-04-16', makeBriefing('sec'));
        })
      ).rejects.toThrow(/permission denied/);
    });

    // Quota mock: the index write succeeds only while it holds ≤ `max` entries.
    const indexHoldsAtMost = (max) =>
      setItemSpy.mockImplementation(function (key, value) {
        if (key === 'aparture-briefing-index') {
          let parsed;
          try {
            parsed = JSON.parse(value);
          } catch {
            parsed = null;
          }
          if (Array.isArray(parsed) && parsed.length > max) {
            const err = new Error('mock quota');
            err.name = 'QuotaExceededError';
            throw err;
          }
        }
        return realSetItem.call(this, key, value);
      });

    it('a quota-prune trims only the hot index and never deletes the cold file', async () => {
      indexHoldsAtMost(1);
      const deleteCalls = [];
      vi.spyOn(global, 'fetch').mockImplementation(async (url, opts) => {
        if (opts?.method === 'DELETE') deleteCalls.push(url);
        return { ok: true, status: 200, json: async () => ({ id: 'x' }) };
      });

      const { result } = renderHook(() => useBriefing({ password: 'pw' }));
      await act(async () => {
        await result.current.saveBriefing('2026-04-15', makeBriefing('old'));
      });
      await act(async () => {
        await result.current.saveBriefing('2026-04-16', makeBriefing('new'));
      });

      // The briefing trimmed from the sidebar index stays on disk.
      expect(deleteCalls).toEqual([]);
      // In-memory history keeps both (live session not disrupted), but the
      // PERSISTED index holds only the newest briefing.
      const persisted = JSON.parse(window.localStorage.getItem('aparture-briefing-index'));
      expect(persisted).toHaveLength(1);
      expect(persisted[0].date).toBe('2026-04-16');
    });

    it('under quota pressure a test run is trimmed before any real briefing', async () => {
      indexHoldsAtMost(2);
      const { result } = renderHook(() => useBriefing({ password: 'pw' }));
      await act(async () => {
        await result.current.saveBriefing('2026-04-14', makeBriefing('real-old'), {
          testMode: false,
        });
        await result.current.saveBriefing('2026-04-15', makeBriefing('dry-run'), {
          testMode: true,
        });
        await result.current.saveBriefing('2026-04-16', makeBriefing('real-new'), {
          testMode: false,
        });
      });

      const persisted = JSON.parse(window.localStorage.getItem('aparture-briefing-index'));
      // Before: the oldest REAL briefing was dropped (and deleted from disk).
      expect(persisted.map((e) => e.briefing.executiveSummary)).toEqual(['real-new', 'real-old']);
    });
  });

  // --- Filesystem tier (Task 9) ---

  describe('saveBriefing — filesystem tier', () => {
    let fetchSpy;

    beforeEach(() => {
      fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ id: 'x', bytesWritten: 0 }),
      });
    });

    afterEach(() => {
      fetchSpy.mockRestore();
    });

    it('POSTs the full entry to /api/briefings with the password', async () => {
      const { result } = renderHook(() => useBriefing({ password: 'test-pw' }));
      await act(async () => {
        await result.current.saveBriefing('2026-04-21', makeBriefing('x'), null, {
          pipelineArchive: { a: 1 },
        });
      });

      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/briefings',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"password":"test-pw"'),
        })
      );

      const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
      expect(body.entry.pipelineArchive).toEqual({ a: 1 });
      expect(body.entry.briefing.executiveSummary).toBe('x');
    });

    it('returns the id even if the POST fails (in-memory state preserved)', async () => {
      fetchSpy.mockRejectedValueOnce(new Error('network down'));
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const { result } = renderHook(() => useBriefing({ password: 'test-pw' }));
      let id;
      await act(async () => {
        id = await result.current.saveBriefing('2026-04-21', makeBriefing('y'));
      });

      expect(id).toBeDefined();
      expect(result.current.current.briefing.executiveSummary).toBe('y');
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });
  });

  // --- loadBriefing (Task 10) ---

  describe('loadBriefing', () => {
    let fetchSpy;

    beforeEach(() => {
      fetchSpy = vi.spyOn(global, 'fetch').mockImplementation(async (url) => {
        if (typeof url === 'string' && url.startsWith('/api/briefings/known')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              id: 'known',
              date: '2026-04-21',
              briefing: { executiveSummary: 'loaded' },
            }),
          };
        }
        if (typeof url === 'string' && url.startsWith('/api/briefings/missing')) {
          return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: 'x', bytesWritten: 0 }),
        };
      });
    });

    afterEach(() => {
      fetchSpy.mockRestore();
    });

    it('returns the current briefing synchronously when id matches current', async () => {
      const { result } = renderHook(() => useBriefing({ password: 'test-pw' }));
      await act(async () => {
        await result.current.saveBriefing('2026-04-21', makeBriefing('in-memory'));
      });
      const id = result.current.current.id;
      const loaded = await result.current.loadBriefing(id);
      expect(loaded.briefing.executiveSummary).toBe('in-memory');
    });

    it('fetches from /api/briefings/[id] for other ids', async () => {
      const { result } = renderHook(() => useBriefing({ password: 'test-pw' }));
      const loaded = await result.current.loadBriefing('known');
      expect(loaded.briefing.executiveSummary).toBe('loaded');
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/api/briefings/known'),
        expect.objectContaining({ headers: { 'x-aparture-password': 'test-pw' } })
      );
    });

    it('returns null on 404', async () => {
      const { result } = renderHook(() => useBriefing({ password: 'test-pw' }));
      const loaded = await result.current.loadBriefing('missing');
      expect(loaded).toBeNull();
    });

    // null means "no such file", after which the app offers removal.
    it('throws on a network or server error, which says nothing about the file', async () => {
      const { result } = renderHook(() => useBriefing({ password: 'test-pw' }));
      fetchSpy.mockRejectedValueOnce(new Error('network down'));
      await expect(result.current.loadBriefing('any')).rejects.toThrow('network down');
      fetchSpy.mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ error: 'EBUSY' }),
      });
      await expect(result.current.loadBriefing('any')).rejects.toThrow('HTTP 500: EBUSY');
    });

    it('skips the fast path and fetches from disk when current is _strippedFromHot', async () => {
      // Simulate a post-refresh rehydrate of a quota-stripped current: the hot
      // copy is flagged + missing heavy fields, but disk has the full entry.
      window.localStorage.setItem(
        'aparture-briefing-current',
        JSON.stringify({
          id: 'known',
          date: '2026-04-21',
          timestamp: 1700000000000,
          archived: false,
          briefing: { executiveSummary: 'stripped-hot-copy' },
          _strippedFromHot: true,
        })
      );
      const { result } = renderHook(() => useBriefing({ password: 'test-pw' }));
      // In-memory current is the stripped form...
      expect(result.current.current._strippedFromHot).toBe(true);
      // ...so loadBriefing(currentId) must NOT short-circuit on it; it hits the
      // disk GET (mocked above to return the full 'loaded' entry).
      const loaded = await result.current.loadBriefing('known');
      expect(loaded.briefing.executiveSummary).toBe('loaded');
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/api/briefings/known'),
        expect.objectContaining({ headers: { 'x-aparture-password': 'test-pw' } })
      );
    });

    it('still takes the fast path for a full (non-stripped) current — no disk read', async () => {
      const { result } = renderHook(() => useBriefing({ password: 'test-pw' }));
      await act(async () => {
        await result.current.saveBriefing('2026-04-21', makeBriefing('full-in-memory'));
      });
      const id = result.current.current.id;
      fetchSpy.mockClear();
      const loaded = await result.current.loadBriefing(id);
      expect(loaded.briefing.executiveSummary).toBe('full-in-memory');
      // No disk GET for the current id when the in-memory copy is complete.
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  // --- deleteBriefing / toggleArchive — filesystem tier (Task 11) ---

  describe('deleteBriefing / toggleArchive — filesystem tier', () => {
    let fetchSpy;

    beforeEach(() => {
      fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ ok: true }),
      });
    });

    afterEach(() => {
      fetchSpy.mockRestore();
    });

    it('deleteBriefing sends DELETE /api/briefings/[id]', async () => {
      const { result } = renderHook(() => useBriefing({ password: 'test-pw' }));
      let id;
      await act(async () => {
        id = await result.current.saveBriefing('2026-04-21', makeBriefing('x'));
      });
      fetchSpy.mockClear();
      await act(async () => {
        await result.current.deleteBriefing(id);
      });
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining(`/api/briefings/${id}`),
        expect.objectContaining({ method: 'DELETE' })
      );
    });

    it('toggleArchive sends PATCH with the new archived flag', async () => {
      const { result } = renderHook(() => useBriefing({ password: 'test-pw' }));
      let id;
      await act(async () => {
        id = await result.current.saveBriefing('2026-04-21', makeBriefing('y'));
      });
      fetchSpy.mockClear();
      await act(async () => {
        await result.current.toggleArchive(id);
      });
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining(`/api/briefings/${id}`),
        expect.objectContaining({
          method: 'PATCH',
          body: expect.stringContaining('"archived":true'),
        })
      );
    });
  });

  // --- Retention never deletes cold files ---

  it('saving many briefings (test runs included) never deletes a cold file', async () => {
    const deleteCalls = [];
    vi.spyOn(global, 'fetch').mockImplementation(async (url, opts) => {
      if (opts?.method === 'DELETE') deleteCalls.push(String(url));
      return { ok: true, status: 200, json: async () => ({ id: 'x', bytesWritten: 0 }) };
    });

    const { result } = renderHook(() => useBriefing({ password: 'pw' }));
    await act(async () => {
      for (let i = 0; i < 95; i++) {
        const d = new Date(Date.UTC(2025, 0, 1));
        d.setUTCDate(d.getUTCDate() + i);
        await result.current.saveBriefing(d.toISOString().slice(0, 10), makeBriefing('x'), {
          testMode: i % 3 === 0,
        });
      }
    });

    // Before: the 91st save rotated the oldest briefing off a 90-entry cap
    // and DELETEd its file — so dry runs permanently erased real briefings.
    expect(result.current.history.length).toBe(95);
    expect(deleteCalls).toEqual([]);
  });

  describe('fitHotIndex — the storage budget', () => {
    const entry = (id, testRun = false) => ({
      id,
      date: '2026-04-01',
      timestamp: 0,
      archived: false,
      ...(testRun ? { testRun: true } : {}),
      briefing: { executiveSummary: 'x'.repeat(100), papers: [] },
    });

    it('leaves an index that fits untouched', () => {
      const entries = [entry('a'), entry('b')];
      expect(fitHotIndex(entries, 10_000)).toBe(entries);
    });

    it('trims test runs (oldest first) before real briefings, then the oldest real', () => {
      // newest-first: r3, t2, r2, t1, r1
      const entries = [entry('r3'), entry('t2', true), entry('r2'), entry('t1', true), entry('r1')];
      const one = JSON.stringify(entry('r1')).length + 1;
      expect(fitHotIndex(entries, one * 3 + 1).map((e) => e.id)).toEqual(['r3', 'r2', 'r1']);
      expect(fitHotIndex(entries, one * 2 + 1).map((e) => e.id)).toEqual(['r3', 'r2']);
    });

    it('never trims below one entry', () => {
      expect(fitHotIndex([entry('a'), entry('b')], 1).map((e) => e.id)).toEqual(['a']);
    });
  });

  // --- Reindex retry on transient failure ---

  describe('reindex retry', () => {
    it('retries the empty-index rebuild after a transient non-OK response when password changes', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      let indexCalls = 0;
      vi.spyOn(global, 'fetch').mockImplementation(async (url) => {
        const u = String(url);
        if (u.includes('/api/briefings?index=1')) {
          indexCalls += 1;
          if (indexCalls === 1) {
            // Transient failure — must NOT permanently forfeit the rebuild.
            return { ok: false, status: 500, json: async () => ({ error: 'boom' }) };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              entries: [
                {
                  id: 'disk-1',
                  date: '2026-04-20',
                  timestamp: 1,
                  archived: false,
                  briefing: { executiveSummary: 'from disk' },
                },
              ],
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ id: 'x' }) };
      });

      const { result, rerender } = renderHook(({ password }) => useBriefing({ password }), {
        initialProps: { password: 'pw' },
      });

      // First attempt 500s — history stays empty, tried-ref stays unset.
      await act(async () => {
        await new Promise((r) => setTimeout(r, 80));
      });
      expect(indexCalls).toBe(1);
      expect(result.current.history).toEqual([]);

      // Password change re-fires the effect — the rebuild now succeeds.
      rerender({ password: 'pw-2' });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 80));
      });
      expect(indexCalls).toBe(2);
      expect(result.current.history.map((b) => b.id)).toEqual(['disk-1']);
      warnSpy.mockRestore();
    });
  });

  // --- Migration from aparture-briefing-history (legacy key) — Task 12 ---

  describe('migration from aparture-briefing-history', () => {
    let fetchSpy;

    beforeEach(() => {
      fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ id: 'x', bytesWritten: 0 }),
      });
    });

    afterEach(() => {
      fetchSpy.mockRestore();
    });

    it('deletes the run copy that earlier versions left in localStorage', () => {
      window.localStorage.setItem('aparture-last-analysis-run', '[]');
      renderHook(() => useBriefing({ password: 'test-pw' }));
      expect(window.localStorage.getItem('aparture-last-analysis-run')).toBeNull();
    });

    it('POSTs each legacy entry and removes the legacy key when all succeed', async () => {
      const legacy = [
        {
          id: 'e1',
          date: '2026-04-20',
          timestamp: 1,
          archived: false,
          briefing: {
            executiveSummary: 'one',
            papers: [{ arxivId: 'a', title: 'A', score: 5 }],
          },
          pipelineArchive: { scoredPapers: [{ x: 1 }] },
        },
        {
          id: 'e2',
          date: '2026-04-19',
          timestamp: 2,
          archived: true,
          briefing: { executiveSummary: 'two', papers: [] },
        },
      ];
      window.localStorage.setItem('aparture-briefing-history', JSON.stringify(legacy));

      const { result } = renderHook(() => useBriefing({ password: 'test-pw' }));

      // Wait for the migration effect
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(window.localStorage.getItem('aparture-briefing-history')).toBeNull();

      // Index is newest-first by timestamp — e2 (ts=2) precedes e1 (ts=1).
      const index = JSON.parse(window.localStorage.getItem('aparture-briefing-index'));
      expect(index).toHaveLength(2);
      expect(index.map((b) => b.id)).toEqual(['e2', 'e1']);
      expect(index[1].briefing.executiveSummary).toBe('one');
      expect(index[1].pipelineArchive).toBeUndefined();

      // In-memory state reflects migrated entries
      expect(result.current.history).toHaveLength(2);
    });

    it('defers migration until password is available (no 401-burning POSTs at mount)', async () => {
      const legacy = [
        {
          id: 'e1',
          date: '2026-04-20',
          timestamp: 1,
          archived: false,
          briefing: { executiveSummary: 'one', papers: [] },
        },
      ];
      window.localStorage.setItem('aparture-briefing-history', JSON.stringify(legacy));

      // Mount with an EMPTY password (mirrors the pre-hydration state).
      // Pre-fix, the effect fired once on mount with passwordRef.current=''
      // and every per-entry POST 401ed, stranding entries in the legacy blob.
      const { rerender } = renderHook(({ password }) => useBriefing({ password }), {
        initialProps: { password: '' },
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(window.localStorage.getItem('aparture-briefing-history')).not.toBeNull();

      // Password hydrates → effect re-fires and the migration runs.
      rerender({ password: 'test-pw' });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(window.localStorage.getItem('aparture-briefing-history')).toBeNull();
      const index = JSON.parse(window.localStorage.getItem('aparture-briefing-index'));
      expect(index.map((b) => b.id)).toEqual(['e1']);
    });

    it('retains failed legacy entries for retry while persisting successes', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      fetchSpy.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) });
      fetchSpy.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({}) });

      const legacy = [
        {
          id: 'fail',
          date: '2026-04-20',
          timestamp: 1,
          archived: false,
          briefing: { executiveSummary: 'bad', papers: [] },
        },
        {
          id: 'ok',
          date: '2026-04-19',
          timestamp: 2,
          archived: false,
          briefing: { executiveSummary: 'good', papers: [] },
        },
      ];
      window.localStorage.setItem('aparture-briefing-history', JSON.stringify(legacy));

      renderHook(() => useBriefing({ password: 'test-pw' }));
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });

      // Failed entry stays in legacy storage for the next mount to retry —
      // dropping it permanently is what previously orphaned briefings.
      const retained = JSON.parse(window.localStorage.getItem('aparture-briefing-history'));
      expect(retained.map((b) => b.id)).toEqual(['fail']);
      const index = JSON.parse(window.localStorage.getItem('aparture-briefing-index'));
      expect(index.map((b) => b.id)).toEqual(['ok']);
      warnSpy.mockRestore();
    });
  });
});
