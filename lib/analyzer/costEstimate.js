// The price of model calls, from the tokens that the providers report. Pricing
// comes from the registry in utils/models.js (USD per million tokens). A call
// that reports its own cost, as OpenRouter's do, counts at that cost.

import { effectivePricing, getModel } from '../../utils/models.js';

// Anthropic counts cache tokens apart from input tokens. This is the price of a
// write to the five-minute cache, as a share of the input price. The price of a
// read differs between models and is in the registry.
const ANTHROPIC_CACHE_WRITE = 1.25;

// Price of one call in USD, or null when the model is unknown or its price was
// not verifiable at snapshot time (never guess). A published promo price applies
// until its end date (effectivePricing). `cost` is what the provider says it
// charged, where it says so.
export function callCost(
  modelId,
  { tokensIn = 0, tokensOut = 0, cacheReadTok = 0, cacheCreateTok = 0, cost }
) {
  if (Number.isFinite(cost)) return cost;
  const entry = getModel(modelId);
  const prices = effectivePricing(entry, new Date());
  if (!prices) return null;
  // OpenAI and xAI include cached tokens in the input count and bill them at a
  // discount that is not modelled here.
  const [read, write] = entry.provider === 'Anthropic' ? [cacheReadTok, cacheCreateTok] : [0, 0];
  const { longPrompt } = entry;
  const factor = tokensIn + read + write > longPrompt?.above ? longPrompt.factor : 1;
  const usd =
    (tokensIn + write * ANTHROPIC_CACHE_WRITE) * prices.inputPerMTok +
    read * (entry.cachedInputPerMTok ?? 0) +
    tokensOut * prices.outputPerMTok;
  return (factor * usd) / 1e6;
}

/**
 * Format a USD amount at cents precision ("$0.03", "$1.87"). Positive
 * amounts that would round to $0.00 render as "< $0.01" so a real (tiny)
 * cost never reads as free. Non-finite input returns ''.
 */
export function formatUsd(x) {
  if (!Number.isFinite(x)) return '';
  if (x > 0 && x < 0.005) return '< $0.01';
  return `$${x.toFixed(2)}`;
}
