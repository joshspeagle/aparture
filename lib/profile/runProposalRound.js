// One automatic proposal round after a briefing: check the gate, ask
// suggest-profile, and keep what it proposes for the reader. Nothing about
// the profile changes here; the reader reviews the proposals in the Suggest
// dialog. Kept out of App so it can be tested without rendering the shell.

import { DEFAULT_MODEL_ID, providerKeyForModel } from '../../utils/models.js';
import { proposalGate } from './autoProposals.js';
import { hasProposals, requestSuggestion } from './requestSuggestion.js';

/**
 * @returns {Promise<{ran: boolean, found?: boolean, reason: string}>}
 */
export async function runProposalRound({
  pendingFeedback,
  autoProposals,
  profile,
  profileName,
  config,
  briefingHistory,
  loadBriefing,
  password,
  briefingDate,
  addStatus = () => {},
  now = Date.now,
  fetchImpl,
}) {
  const gate = proposalGate(pendingFeedback, {
    evaluatedIds: autoProposals.evaluatedIds,
    hasPendingProposal: Boolean(autoProposals.pending),
  });
  if (!gate.run) return { ran: false, reason: gate.reason };
  const roundId = autoProposals.beginRound(profileName);
  if (!roundId) return { ran: false, reason: 'another round is running' };
  addStatus(`Preparing profile proposals (${gate.reason})…`);
  const briefingModel = config?.briefingModel ?? config?.pdfModel ?? DEFAULT_MODEL_ID;
  const { response, sentEvents } = await requestSuggestion({
    profile: profile?.content ?? '',
    notes: profile?.notes ?? [],
    // Also what earlier rounds weighed, so that a pattern spread over several
    // rounds is seen whole. What the cap leaves out goes first in the next round.
    events: pendingFeedback,
    cap: { weighedIds: autoProposals.evaluatedIds },
    rejectedSuggestions: profile?.rejectedSuggestions ?? [],
    briefingHistory,
    loadBriefing,
    briefingModel,
    provider: providerKeyForModel(briefingModel),
    password,
    ...(fetchImpl ? { fetchImpl } : {}),
  }).catch((err) => {
    autoProposals.cancelRound(roundId);
    throw err;
  });
  const found = hasProposals(response);
  const pendingIds = new Set(pendingFeedback.map((e) => e.id));
  const isRecorded = autoProposals.recordRound({
    roundId,
    pending: found ? { response, sentEvents, createdAt: now(), briefingDate, profileName } : null,
    evaluatedIds: sentEvents.map((e) => e.id),
    // Weighed earlier and no longer pending.
    settledIds: autoProposals.evaluatedIds.filter((id) => !pendingIds.has(id)),
  });
  if (!isRecorded) {
    addStatus('Dropped the profile proposals, because their profile was deleted.');
    return { ran: true, found: false, reason: 'the profile was deleted' };
  }
  addStatus(
    found
      ? '✓ Profile proposals ready for review.'
      : 'No profile changes proposed from the recent feedback.'
  );
  return { ran: true, found, reason: gate.reason };
}
