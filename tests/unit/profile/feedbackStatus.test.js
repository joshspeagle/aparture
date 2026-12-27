import { describe, it, expect } from 'vitest';
import { isTestFeedback } from '../../../lib/profile/feedbackStatus.js';

describe('isTestFeedback', () => {
  it('flags events stamped testMode', () => {
    expect(isTestFeedback({ type: 'star', testMode: true })).toBe(true);
    expect(isTestFeedback({ type: 'star' })).toBe(false);
  });

  it('flags legacy filter overrides with invalid verdicts (the old dry-run "123")', () => {
    expect(
      isTestFeedback({ type: 'filter-override', originalVerdict: 123, newVerdict: 'NO' })
    ).toBe(true);
    expect(
      isTestFeedback({ type: 'filter-override', originalVerdict: undefined, newVerdict: 'YES' })
    ).toBe(true);
    expect(
      isTestFeedback({ type: 'filter-override', originalVerdict: 'NO', newVerdict: 'YES' })
    ).toBe(false);
    for (const newVerdict of [null, 'yes', 'Maybe', '', 'PROBABLY']) {
      const event = { type: 'filter-override', originalVerdict: 'NO', newVerdict };
      expect(isTestFeedback(event), String(newVerdict)).toBe(true);
    }
  });
});
