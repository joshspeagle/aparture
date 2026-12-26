import { describe, it, expect } from 'vitest';
import { estimateTokens } from '../../../lib/llm/tokenBudget.js';

describe('estimateTokens', () => {
  it('counts about four characters to a token', () => {
    expect(estimateTokens({ text: 'a'.repeat(400) })).toBe(100);
  });

  it('rounds up partial tokens', () => {
    expect(estimateTokens({ text: 'hello' })).toBe(2);
  });

  it('treats missing text as zero tokens', () => {
    expect(estimateTokens({})).toBe(0);
  });
});
