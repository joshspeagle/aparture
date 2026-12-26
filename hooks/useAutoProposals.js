import { useCallback } from 'react';
import { safeSetItem } from '../lib/persistence/safeStorage.js';
import { rememberEvaluated } from '../lib/profile/autoProposals.js';
import { useSharedStorage } from './useSharedStorage.js';

// Proposals that wait for the reader, plus the ids of feedback an automatic
// round has already weighed (lib/profile/autoProposals.js). localStorage-backed
// like the other hooks. `pending` holds at most one proposal per named
// profile, because its edits fit the text of the profile it was made for. A
// proposal without `profileName` is older than that field.
const PROPOSALS_STORE = {
  key: 'aparture-auto-proposals',
  empty: { pending: [], evaluatedIds: [] },
  load: (parsed) => ({
    // Older versions stored a single proposal.
    pending: [parsed?.pending].flat().filter((p) => p?.response),
    evaluatedIds: Array.isArray(parsed?.evaluatedIds) ? parsed.evaluatedIds : [],
  }),
  save: (state) => void safeSetItem(PROPOSALS_STORE.key, JSON.stringify(state)),
};

const isFor = (profileName) => (proposal) =>
  !proposal.profileName || proposal.profileName === profileName;
const withoutProposalFor = (pending, profileName) => pending.filter((p) => !isFor(profileName)(p));

export function useAutoProposals(activeProfileName) {
  const [state, update] = useSharedStorage(PROPOSALS_STORE);

  // A finished round: `pending` is {response, sentEvents, profileName,
  // createdAt, briefingDate} when it found something to propose, else null.
  const recordRound = useCallback(
    ({ pending, evaluatedIds, pendingIds }) =>
      update((prev) => ({
        pending: pending
          ? [...withoutProposalFor(prev.pending, pending.profileName), pending]
          : prev.pending,
        evaluatedIds: evaluatedIds
          ? rememberEvaluated(prev.evaluatedIds, evaluatedIds, pendingIds)
          : prev.evaluatedIds,
      })),
    [update]
  );

  const clearPending = useCallback(
    () =>
      update((prev) => ({
        ...prev,
        pending: withoutProposalFor(prev.pending, activeProfileName),
      })),
    [update, activeProfileName]
  );

  const renameProfile = useCallback(
    (from, to) =>
      update((prev) => ({
        ...prev,
        pending: prev.pending.map((p) => (p.profileName === from ? { ...p, profileName: to } : p)),
      })),
    [update]
  );

  const dropProfile = useCallback(
    (name) =>
      update((prev) => ({
        ...prev,
        pending: prev.pending.filter((p) => p.profileName !== name),
      })),
    [update]
  );

  return {
    pending: state.pending.find(isFor(activeProfileName)) ?? null,
    evaluatedIds: state.evaluatedIds,
    recordRound,
    clearPending,
    renameProfile,
    dropProfile,
  };
}
