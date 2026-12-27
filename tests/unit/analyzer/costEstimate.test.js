import { describe, it, expect } from 'vitest';
import { callCost, formatUsd } from '../../../lib/analyzer/costEstimate.js';
import { MODEL_REGISTRY } from '../../../utils/models.js';

const pricesOf = (model) => MODEL_REGISTRY[model];

describe('callCost', () => {
  it('prices input and output tokens from the registry', () => {
    const { inputPerMTok, outputPerMTok } = pricesOf('claude-sonnet-5.6');
    expect(callCost('claude-sonnet-5.6', { tokensIn: 30_000, tokensOut: 1500 })).toBeCloseTo(
      (30_000 * inputPerMTok + 1500 * outputPerMTok) / 1e6,
      10
    );
  });

  it('uses the cost that a call reports, whether or not its model has a price', () => {
    const call = { tokensIn: 1_000_000, tokensOut: 0, cost: 0.02 };
    expect(callCost('openrouter/meta/muse-spark-1.3', call)).toBe(0.02);
    expect(callCost('openrouter/z-ai/glm-5.4', call)).toBe(0.02);
  });

  it("counts the user's own server as free and an unpriced model as unknown", () => {
    const call = { tokensIn: 1000, tokensOut: 1000 };
    expect(callCost('own-server/qwen3.8:27b', call)).toBe(0);
    expect(callCost('openrouter/z-ai/glm-5.4', call)).toBeNull();
    expect(callCost('mystery-model', call)).toBeNull();
  });

  it("bills Anthropic cache reads at each model's own rate", () => {
    const cost = (model) => callCost(model, { cacheReadTok: 100_000 });
    // 0.1x, 0.05x and 0.025x the input price respectively.
    expect(cost('claude-haiku-5.5')).toBeCloseTo(0.001, 10);
    expect(cost('claude-opus-5.6')).toBeCloseTo(0.02, 10);
    expect(cost('claude-fable-5.2')).toBeCloseTo(0.02, 10);
  });

  it('bills Anthropic cache writes at 1.25 times the input rate', () => {
    expect(callCost('claude-sonnet-5.6', { cacheCreateTok: 1_000_000 })).toBeCloseTo(
      pricesOf('claude-sonnet-5.6').inputPerMTok * 1.25,
      10
    );
  });

  it('adds no cache-read surcharge for other providers, whose input count has them', () => {
    const call = { tokensIn: 1_000_000, tokensOut: 0 };
    const cost = callCost('gpt-6-luna', call);
    expect(cost).toBeGreaterThan(0);
    expect(callCost('gpt-6-luna', { ...call, cacheReadTok: 500_000 })).toBeCloseTo(cost, 10);
  });

  it('bills a long Haiku 5.5 prompt at the higher rate', () => {
    const { inputPerMTok, outputPerMTok } = pricesOf('claude-haiku-5.5');
    const cost = (call) => callCost('claude-haiku-5.5', call);
    const base = (150_000 * inputPerMTok + 2000 * outputPerMTok) / 1e6;
    expect(cost({ tokensIn: 150_000, tokensOut: 2000 })).toBeCloseTo(5 * base, 10);
    expect(2 * cost({ tokensIn: 75_000, tokensOut: 1000 })).toBeCloseTo(base, 10);
    // Cached tokens are part of the prompt.
    expect(cost({ cacheReadTok: 100_001 })).toBeCloseTo(
      (5 * 0.1 * 100_001 * inputPerMTok) / 1e6,
      10
    );
  });

  it('doubles the price of a Grok call once its prompt reaches 200K tokens', () => {
    const { inputPerMTok, outputPerMTok } = pricesOf('grok-4.7');
    const cost = (tokensIn) => callCost('grok-4.7', { tokensIn, tokensOut: 1000 });
    const price = (tokensIn) => (tokensIn * inputPerMTok + 1000 * outputPerMTok) / 1e6;
    expect(cost(199_999)).toBeCloseTo(price(199_999), 10);
    expect(cost(200_000)).toBeCloseTo(2 * price(200_000), 10);
  });
});

describe('formatUsd', () => {
  it('formats at cents precision', () => {
    expect(formatUsd(0.034)).toBe('$0.03');
    expect(formatUsd(1.875)).toBe('$1.88');
    expect(formatUsd(12)).toBe('$12.00');
    expect(formatUsd(0)).toBe('$0.00');
  });

  it('renders tiny positive amounts as "< $0.01" instead of $0.00', () => {
    expect(formatUsd(0.001)).toBe('< $0.01');
  });

  it('returns an empty string for non-finite input', () => {
    expect(formatUsd(null)).toBe('');
    expect(formatUsd(NaN)).toBe('');
    expect(formatUsd(undefined)).toBe('');
  });
});
