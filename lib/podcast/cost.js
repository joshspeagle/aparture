// What an episode costs: a projection before it is made, and the actual spend
// from the token and character counts saved with it.

import { effectivePricing } from '../../utils/models.js';
import { AUDIO_TOKENS_PER_SECOND, SPEECH_MODELS } from '../../utils/speechModels.js';
import { callCost } from '../analyzer/costEstimate.js';
import { podcastLengthInfo, WORDS_PER_MINUTE } from '../notebooklm/podcastLength.js';

// Planning numbers, which are estimates. The papers
// are read four times: for the plan, the draft, the edit, and the audit. Output
// covers the plan, the audit, and the thinking tokens, and then the script,
// written twice at about two tokens a word. A second edit is not included.
const TEXT_TOKENS = { inputBase: 20_000, inputPerPaper: 8800, outputBase: 14_000, perWord: 4 };

const TEXT_CALLS = 4;

// Spaces and punctuation included.
const CHARACTERS_PER_WORD = 6;

// Episodes saved before characters were counted were not billed by them.
function speechCost(speechModel, { tokensIn, tokensOut, characters = 0 }) {
  const model = SPEECH_MODELS[speechModel];
  const rates = effectivePricing(model);
  if (!rates) return null;
  const { inputPerMChar = 0 } = model;
  return (
    (tokensIn * rates.inputPerMTok + tokensOut * rates.outputPerMTok + characters * inputPerMChar) /
    1e6
  );
}

const sum = (a, b) => (a === null || b === null ? null : a + b);

/** Projected cost in USD, or null when a price is unknown. */
export function estimateEpisodeCost({ length, paperCount, textModel, speechModel }) {
  const { minMinutes, maxMinutes } = podcastLengthInfo(length);
  const seconds = ((minMinutes + maxMinutes) / 2) * 60;
  const words = (seconds / 60) * WORDS_PER_MINUTE;
  const tokensIn = TEXT_TOKENS.inputBase + TEXT_TOKENS.inputPerPaper * paperCount;
  const tokensOut = TEXT_TOKENS.outputBase + TEXT_TOKENS.perWord * words;
  // The price can depend on the size of one call's prompt.
  const each = callCost(textModel, {
    tokensIn: tokensIn / TEXT_CALLS,
    tokensOut: tokensOut / TEXT_CALLS,
  });
  const speech = {
    tokensIn: 0, // under 1% of what Google's voices cost
    tokensOut: seconds * AUDIO_TOKENS_PER_SECOND,
    characters: words * CHARACTERS_PER_WORD,
  };
  return sum(each === null ? null : each * TEXT_CALLS, speechCost(speechModel, speech));
}

/** Cost of a saved episode in USD at today's prices, or null. */
export function episodeCost(episode) {
  if (
    !Array.isArray(episode.textUsage) ||
    !episode.speechUsage ||
    typeof episode.speechUsage !== 'object'
  ) {
    return null;
  }
  return sum(
    episode.textUsage.map((call) => callCost(episode.textModel, call)).reduce(sum, 0),
    speechCost(episode.speechModel, episode.speechUsage)
  );
}
