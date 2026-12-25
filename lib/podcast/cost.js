// What an episode costs: a projection before it is made, and the actual spend
// from the token counts saved with it.

import { effectivePricing, MODEL_REGISTRY } from '../../utils/models.js';
import { AUDIO_TOKENS_PER_SECOND, SPEECH_MODELS } from '../../utils/speechModels.js';
import { podcastLengthInfo, WORDS_PER_MINUTE } from '../notebooklm/podcastLength.js';

// Planning numbers, like those in lib/analyzer/costEstimate.js. The papers
// are read four times: for the plan, the draft, the edit, and the audit. Output
// covers the plan, the audit, and the thinking tokens, and then the script,
// written twice at about two tokens a word. A second edit is not included.
const TEXT_TOKENS = { inputBase: 20_000, inputPerPaper: 8800, outputBase: 14_000, perWord: 4 };

function price(entry, usage) {
  const rates = effectivePricing(entry);
  if (!rates || !usage) return null;
  // Anthropic counts cached input apart from the rest, and bills writing it at
  // 1.25 times the input price and reading it at a tenth. Others include it.
  const cached =
    entry.provider === 'Anthropic'
      ? 1.25 * (usage.cacheCreateTok ?? 0) + 0.1 * (usage.cacheReadTok ?? 0)
      : 0;
  return (
    ((usage.tokensIn + cached) * rates.inputPerMTok + usage.tokensOut * rates.outputPerMTok) / 1e6
  );
}

const sum = (a, b) => (a === null || b === null ? null : a + b);

/** Projected cost in USD, or null when a price is unknown. */
export function estimateEpisodeCost({ length, paperCount, textModel, speechModel }) {
  const { minMinutes, maxMinutes } = podcastLengthInfo(length);
  const seconds = ((minMinutes + maxMinutes) / 2) * 60;
  const text = {
    tokensIn: TEXT_TOKENS.inputBase + TEXT_TOKENS.inputPerPaper * paperCount,
    tokensOut: TEXT_TOKENS.outputBase + TEXT_TOKENS.perWord * (seconds / 60) * WORDS_PER_MINUTE,
  };
  // The voice's text input is under 1% of its cost.
  const speech = { tokensIn: 0, tokensOut: seconds * AUDIO_TOKENS_PER_SECOND };
  return sum(price(MODEL_REGISTRY[textModel], text), price(SPEECH_MODELS[speechModel], speech));
}

/** Cost of a saved episode in USD at today's prices, or null. */
export const episodeCost = (episode) =>
  sum(
    price(MODEL_REGISTRY[episode.textModel], episode.textUsage),
    price(SPEECH_MODELS[episode.speechModel], episode.speechUsage)
  );
