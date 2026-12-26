import { describe, it, expect } from 'vitest';
import {
  REJECTED_SUGGESTIONS_SENT,
  rejectedSuggestionPromptItems,
  resolveSuggestionOutcome,
} from '../../../lib/profile/suggestOutcome.js';

describe('rejectedSuggestionPromptItems', () => {
  it('turns stored rejections into request items, newest first, capped', () => {
    const stored = Array.from({ length: 15 }, (_, i) => ({
      rationale: `r${i}`,
      edit: { type: 'insert', anchor: 'a', content: `c${i}` },
      rejectedAt: 100 - i,
    }));
    const items = rejectedSuggestionPromptItems(stored);
    expect(items).toHaveLength(REJECTED_SUGGESTIONS_SENT);
    expect(items[0]).toEqual({
      type: 'rejected-suggestion',
      rationale: 'r0',
      edit: { type: 'insert', anchor: 'a', content: 'c0' },
      rejectedAt: 100,
    });
    expect(rejectedSuggestionPromptItems(undefined)).toEqual([]);
    expect(rejectedSuggestionPromptItems([{ rationale: 'no edit' }])).toEqual([]);
  });
});

describe('resolveSuggestionOutcome', () => {
  const sentEvents = ['star', 'note', 'answer', 'uncited'].map((id) => ({ id }));
  const changes = [
    { id: 'c1', eventIds: ['star'] },
    { id: 'c2', eventIds: ['star', 'note', 'answer'] },
  ];

  it('marks only the events that an accepted change names, whatever their type', () => {
    const out = resolveSuggestionOutcome({ sentEvents, changes, acceptedIds: ['c1'] });
    expect(out.accepted).toEqual([changes[0]]);
    expect(out.rejected).toEqual([changes[1]]);
    expect(out.incorporatedEventIds).toEqual(['star']);
    expect(
      resolveSuggestionOutcome({ sentEvents, changes, acceptedIds: new Set(['c1', 'c2']) })
        .incorporatedEventIds
    ).toEqual(['star', 'note', 'answer']);
  });

  it('marks nothing when no change was accepted, or when an older proposal names no events', () => {
    expect(
      resolveSuggestionOutcome({ sentEvents, changes, acceptedIds: [] }).incorporatedEventIds
    ).toEqual([]);
    expect(
      resolveSuggestionOutcome({ sentEvents, changes: [{ id: 'old' }], acceptedIds: ['old'] })
        .incorporatedEventIds
    ).toEqual([]);
  });
});
