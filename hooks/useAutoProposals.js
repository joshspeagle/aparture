import { useCallback } from 'react';
import { safeSetItem } from '../lib/persistence/safeStorage.js';
import { makeId } from '../lib/makeId.js';
import { rememberEvaluated } from '../lib/profile/autoProposals.js';
import { useSharedStorage } from './useSharedStorage.js';

// Proposals that wait for the reader, plus the ids of feedback an automatic
// round has already weighed (lib/profile/autoProposals.js). localStorage-backed
// like the other hooks. `pending` holds at most one proposal per named
// profile, because its edits fit the text of the profile it was made for. A
// proposal without `profileName` is older than that field. `round` is the
// automatic round that runs now, in any open tab: {id, profileName, startedAt}.
const PROPOSALS_STORE = {
  key: 'aparture-auto-proposals',
  empty: { pending: [], evaluatedIds: [], round: null },
  load: (parsed) => ({
    // Older versions stored a single proposal.
    pending: [parsed?.pending].flat().filter((p) => p?.response),
    evaluatedIds: Array.isArray(parsed?.evaluatedIds) ? parsed.evaluatedIds : [],
    round: parsed?.round ?? null,
  }),
  save: (state) => void safeSetItem(PROPOSALS_STORE.key, JSON.stringify(state)),
};

// A tab that closes mid-round leaves its round behind. suggest-profile makes up
// to three model calls, and each ends within 20 minutes (lib/llm/callModel.js).
export const ROUND_LIFETIME_MS = 60 * 60_000;

const isFor = (profileName) => (proposal) =>
  !proposal.profileName || proposal.profileName === profileName;
const withoutProposalFor = (pending, profileName) => pending.filter((p) => !isFor(profileName)(p));

export function useAutoProposals(activeProfileName) {
  const [state, update] = useSharedStorage(PROPOSALS_STORE);

  // Two rounds at once would send the same feedback, so this returns null while
  // another one runs, else the id for recordRound or cancelRound.
  const beginRound = useCallback(
    (profileName) => {
      const startedAt = Date.now();
      const round = { id: makeId(), profileName, startedAt };
      let isFree = true;
      update((prev) => {
        isFree = !prev.round || startedAt - prev.round.startedAt >= ROUND_LIFETIME_MS;
        return isFree ? { ...prev, round } : prev;
      });
      return isFree ? round.id : null;
    },
    [update]
  );

  const cancelRound = useCallback(
    (roundId) => update((prev) => (prev.round?.id === roundId ? { ...prev, round: null } : prev)),
    [update]
  );

  // A finished round: `pending` is {response, sentEvents, profileName,
  // createdAt, briefingDate} when it found something to propose, else null. With
  // a `roundId`, the proposal goes to the profile under its current name.
  // Returns false when nothing was recorded, because that profile was deleted.
  const recordRound = useCallback(
    ({ pending, evaluatedIds, settledIds, roundId }) => {
      let isRecorded = true;
      update((prev) => {
        if (roundId && prev.round?.id !== roundId) {
          isRecorded = false;
          return prev;
        }
        const profileName = roundId ? prev.round.profileName : pending?.profileName;
        return {
          pending: pending
            ? [...withoutProposalFor(prev.pending, profileName), { ...pending, profileName }]
            : prev.pending,
          evaluatedIds: evaluatedIds
            ? rememberEvaluated(prev.evaluatedIds, evaluatedIds, settledIds)
            : prev.evaluatedIds,
          round: roundId ? null : prev.round,
        };
      });
      return isRecorded;
    },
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
    (from, to) => {
      const renamed = (item) => (item?.profileName === from ? { ...item, profileName: to } : item);
      update((prev) => ({
        ...prev,
        pending: prev.pending.map(renamed),
        round: renamed(prev.round),
      }));
    },
    [update]
  );

  const dropProfile = useCallback(
    (name) =>
      update((prev) => ({
        ...prev,
        pending: prev.pending.filter((p) => p.profileName !== name),
        round: prev.round?.profileName === name ? null : prev.round,
      })),
    [update]
  );

  return {
    pending: state.pending.find(isFor(activeProfileName)) ?? null,
    evaluatedIds: state.evaluatedIds,
    beginRound,
    cancelRound,
    recordRound,
    clearPending,
    renameProfile,
    dropProfile,
  };
}
