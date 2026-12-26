// An automatic round and what happens to its profile while the model answers.
// The hook, its storage and the round are real, and only the server is mocked.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { ROUND_LIFETIME_MS, useAutoProposals } from '../../../hooks/useAutoProposals.js';
import { runProposalRound } from '../../../lib/profile/runProposalRound.js';

const ANSWER = { id: 'a1', type: 'answer', briefingDate: 'd1', timestamp: 1 };
const PROPOSES = {
  ok: true,
  json: async () => ({ changes: [{ id: 'c1', rationale: 'r', edit: {} }], noteChanges: [] }),
};

const openTab = (profileName = 'Old') => renderHook(() => useAutoProposals(profileName)).result;
const stored = () => JSON.parse(localStorage.getItem('aparture-auto-proposals'));

// Starts a round and leaves the request open. `answer(reply)` ends it.
function startRound(tab, { profileName = 'Old', pendingFeedback = [ANSWER] } = {}) {
  const addStatus = vi.fn();
  let settle;
  const reply = new Promise((resolve, reject) => (settle = { resolve, reject }));
  const fetchImpl = vi.fn(() => reply);
  let done;
  act(() => {
    done = runProposalRound({
      pendingFeedback,
      autoProposals: tab.current,
      profile: { content: 'text' },
      profileName,
      config: {},
      addStatus,
      fetchImpl,
    });
  });
  // A failure is asserted later, after React has settled.
  done.catch(() => {});
  const finish = async (method, value) => {
    await act(async () => settle[method](value));
    return done;
  };
  return {
    done,
    fetchImpl,
    addStatus,
    answer: (reply = PROPOSES) => finish('resolve', reply),
    fail: (error) => finish('reject', error),
  };
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('two rounds', () => {
  it.each([
    ['in one tab', (tab) => tab],
    ['in two tabs', () => openTab()],
  ])('never run at once %s', async (_, other) => {
    const tab = openTab();
    const first = startRound(tab);
    const second = startRound(other(tab), { pendingFeedback: [ANSWER, { ...ANSWER, id: 'a2' }] });
    expect(await second.done).toEqual({ ran: false, reason: 'another round is running' });
    expect(second.fetchImpl).not.toHaveBeenCalled();
    expect(second.addStatus).not.toHaveBeenCalled();

    expect(await first.answer()).toMatchObject({ ran: true, found: true });
    expect(stored()).toMatchObject({ evaluatedIds: ['a1'], round: null });
    expect(stored().pending).toHaveLength(1);
  });

  it('a failed round makes room for the next one', async () => {
    const tab = openTab();
    const first = startRound(tab);
    await expect(first.fail(new Error('offline'))).rejects.toThrow('offline');
    expect(stored()).toEqual({ pending: [], evaluatedIds: [], round: null });
    const second = startRound(tab);
    expect(await second.answer()).toMatchObject({ found: true });
  });

  it('a round that a closed tab left behind expires', async () => {
    startRound(openTab());
    const tab = openTab();
    expect(await startRound(tab).done).toMatchObject({ ran: false });
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + ROUND_LIFETIME_MS);
    expect(await startRound(tab).answer()).toMatchObject({ found: true });
  });
});

describe('a profile that changes during its round', () => {
  it('gets the proposal under its new name', async () => {
    const tab = openTab('New');
    const round = startRound(tab);
    act(() => tab.current.renameProfile('Old', 'New'));
    expect(await round.answer()).toMatchObject({ found: true });
    expect(tab.current.pending).toMatchObject({ profileName: 'New' });
    expect(stored().pending).toHaveLength(1);
  });

  it('gets it under the new name when another tab renames it', async () => {
    const round = startRound(openTab());
    const other = openTab('New');
    act(() => other.current.renameProfile('Old', 'New'));
    await round.answer();
    expect(stored().pending).toMatchObject([{ profileName: 'New' }]);
  });

  it('takes its proposal along when it is deleted, and the feedback stays unweighed', async () => {
    const tab = openTab('Other');
    const round = startRound(tab);
    act(() => tab.current.dropProfile('Old'));
    expect(await round.answer()).toMatchObject({ found: false });
    expect(stored()).toEqual({ pending: [], evaluatedIds: [], round: null });
    expect(round.addStatus).toHaveBeenLastCalledWith(
      'Dropped the profile proposals, because their profile was deleted.'
    );
  });

  it('is not affected by a change to another profile', async () => {
    const tab = openTab();
    const round = startRound(tab);
    act(() => {
      tab.current.renameProfile('Second', 'Third');
      tab.current.dropProfile('Third');
    });
    await round.answer();
    expect(tab.current.pending).toMatchObject({ profileName: 'Old' });
  });
});
