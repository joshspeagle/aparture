import { useCallback } from 'react';
import { safeSetItem } from '../lib/persistence/safeStorage.js';
import { rememberEvaluated } from '../lib/profile/autoProposals.js';
import { useSharedStorage } from './useSharedStorage.js';

// Proposals the editor prepared after a briefing, waiting for the reader,
// plus the ids of feedback an automatic round has already weighed
// (lib/profile/autoProposals.js). localStorage-backed like the other hooks.
const PROPOSALS_STORE = {
  key: 'aparture-auto-proposals',
  empty: { pending: null, evaluatedIds: [] },
  load: (parsed) => ({
    pending: parsed?.pending?.response ? parsed.pending : null,
    evaluatedIds: Array.isArray(parsed?.evaluatedIds) ? parsed.evaluatedIds : [],
  }),
  save: (state) => void safeSetItem(PROPOSALS_STORE.key, JSON.stringify(state)),
};

export function useAutoProposals() {
  const [state, update] = useSharedStorage(PROPOSALS_STORE);

  // A finished round: `pending` is {response, sentEvents, createdAt,
  // briefingDate} when it found something to propose, else null.
  const recordRound = useCallback(
    ({ pending, evaluatedIds }) =>
      update((prev) => ({
        pending: pending ?? prev.pending,
        evaluatedIds: rememberEvaluated(prev.evaluatedIds, evaluatedIds ?? []),
      })),
    [update]
  );

  const clearPending = useCallback(() => update((prev) => ({ ...prev, pending: null })), [update]);

  return {
    pending: state.pending,
    evaluatedIds: state.evaluatedIds,
    recordRound,
    clearPending,
  };
}
