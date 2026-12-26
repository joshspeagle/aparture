// Decides which feedback events a profile suggestion actually used, once the
// user has accepted or rejected its changes in the Suggest dialog.
//
// Only events behind an ACCEPTED change count as incorporated. Everything
// else — events the user unticked, events behind changes they rejected, and
// every event when they rejected all changes or the model proposed none —
// stays pending, so it is sent again next time and can accumulate into a
// pattern instead of being marked "already incorporated" without ever
// having been used.
//
// Each change names the events it rests on (`eventIds`, which the route derives
// from the change's `evidence`), and only those count as used.

// How many remembered rejections ride along with each Suggest request. The
// profile keeps up to 20 (useProfile); the most recent 10 are enough to stop
// the model re-proposing what the user just turned down.
export const REJECTED_SUGGESTIONS_SENT = 10;

// Rejected changes travel in the request's `feedback` array as
// `type: 'rejected-suggestion'` items, rendered by lib/profile/
// suggestPrompt.js into their own "previously rejected" section. They are
// added after the comment cap and are never feedback events: nothing in
// useFeedback stores them, and they are not part of the attribution input.
export function rejectedSuggestionPromptItems(
  rejectedSuggestions,
  limit = REJECTED_SUGGESTIONS_SENT
) {
  if (!Array.isArray(rejectedSuggestions)) return [];
  return rejectedSuggestions
    .filter((r) => r?.edit?.type || r?.note?.action)
    .slice(0, limit)
    .map((r) => ({
      type: 'rejected-suggestion',
      rationale: r.rationale ?? '',
      ...(r.note?.action ? { note: r.note } : { edit: r.edit }),
      rejectedAt: r.rejectedAt ?? null,
    }));
}

/**
 * @param {{
 *   sentEvents: Array<object>,   // the feedback events actually POSTed
 *   changes: Array<{id: string, eventIds?: string[]}>,
 *   acceptedIds: Array<string> | Set<string>,
 * }} input
 * @returns {{accepted: Array<object>, rejected: Array<object>, incorporatedEventIds: string[]}}
 */
export function resolveSuggestionOutcome({ sentEvents = [], changes = [], acceptedIds = [] }) {
  const acceptedSet = new Set(acceptedIds);
  const accepted = changes.filter((c) => acceptedSet.has(c.id));
  const rejected = changes.filter((c) => !acceptedSet.has(c.id));
  const used = new Set(accepted.flatMap((c) => c.eventIds ?? []));
  return {
    accepted,
    rejected,
    incorporatedEventIds: sentEvents.filter((e) => used.has(e.id)).map((e) => e.id),
  };
}
