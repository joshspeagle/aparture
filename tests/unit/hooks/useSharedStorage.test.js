// Two open tabs share one localStorage. Each renderHook below is one tab;
// jsdom, like a browser, sends no storage event to the tab that wrote.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useFeedback } from '../../../hooks/useFeedback.js';
import { useBriefing } from '../../../hooks/useBriefing.js';
import { useSeenPapers } from '../../../hooks/useSeenPapers.js';
import { useAutoProposals } from '../../../hooks/useAutoProposals.js';

const paper = (arxivId) => ({ arxivId, paperTitle: arxivId, briefingDate: '2026-12-24' });
const stored = (key) => JSON.parse(localStorage.getItem(key));
const openTab = (hook) => renderHook(hook).result;
const storageEvent = (key) =>
  act(() => {
    window.dispatchEvent(
      new window.StorageEvent('storage', { key, newValue: localStorage.getItem(key) })
    );
  });

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ ids: [], entries: [] }),
  });
});
afterEach(() => vi.restoreAllMocks());

describe('two tabs', () => {
  it('keep the feedback of both, and a deletion stays deleted', () => {
    const a = openTab(() => useFeedback());
    act(() => a.current.addStar(paper('1')));
    const b = openTab(() => useFeedback());
    act(() => a.current.addStar(paper('2')));
    act(() => b.current.addStar(paper('3')));
    const ids = () => stored('aparture-feedback').events.map((e) => e.arxivId);
    expect(ids()).toEqual(['1', '2', '3']);

    act(() => a.current.removeEvent(a.current.events[0].id));
    act(() => b.current.addGeneralComment('Later', '2026-12-24'));
    expect(ids()).toEqual(['2', '3', undefined]);
  });

  it('show each other their changes', () => {
    const a = openTab(() => useFeedback());
    const b = openTab(() => useFeedback());
    act(() => a.current.addStar(paper('1')));
    storageEvent('aparture-feedback');
    expect(b.current.events).toHaveLength(1);
    // A click on the lit star in the second tab takes the star back.
    act(() => b.current.addStar(paper('1')));
    expect(stored('aparture-feedback').events).toEqual([]);
  });

  it('list the briefings of both, and a deleted one does not come back', async () => {
    const save = (tab, text) =>
      act(async () => {
        await tab.current.saveBriefing('2026-12-24', { executiveSummary: text, papers: [] });
      });
    const listed = () => stored('aparture-briefing-index').map((b) => b.briefing.executiveSummary);
    const a = openTab(() => useBriefing({ password: 'pw' }));
    const b = openTab(() => useBriefing({ password: 'pw' }));
    await save(a, 'A1');
    await save(b, 'B1');
    expect(listed()).toEqual(['B1', 'A1']);

    await act(async () => a.current.deleteBriefing(a.current.history.at(-1).id));
    await save(b, 'B2');
    expect(listed()).toEqual(['B2', 'B1']);
  });

  it('merge the seen papers, and the covered date only moves forward', async () => {
    const a = openTab(() => useSeenPapers({ password: 'pw' }));
    const b = openTab(() => useSeenPapers({ password: 'pw' }));
    await waitFor(() => expect(a.current.ready && b.current.ready).toBe(true));
    act(() => a.current.recordRun([{ id: 'a' }], Date.now(), '2026-12-24'));
    act(() => b.current.recordRun([{ id: 'b' }], Date.now(), '2026-12-23'));
    expect(stored('aparture-seen-papers-index')).toMatchObject({
      a: expect.any(String),
      b: expect.any(String),
      _coveredThrough: '2026-12-24',
    });
  });

  it('keep pending proposals that the other tab stored', () => {
    const a = openTab(() => useAutoProposals());
    const b = openTab(() => useAutoProposals());
    act(() => a.current.recordRound({ pending: { response: { changes: [{}] } } }));
    act(() => b.current.recordRound({ pending: null, evaluatedIds: ['e1'], pendingIds: ['e1'] }));
    expect(stored('aparture-auto-proposals')).toMatchObject({
      pending: [{ response: { changes: [{}] } }],
      evaluatedIds: ['e1'],
    });
  });

  it('a cleared storage does not empty an open tab', () => {
    const a = openTab(() => useFeedback());
    act(() => a.current.addStar(paper('1')));
    localStorage.clear();
    act(() => a.current.addStar(paper('2')));
    expect(stored('aparture-feedback').events).toHaveLength(2);
  });
});
