const CHARS_PER_TOKEN = 4;

/**
 * About how many tokens a text has, at four characters each for every provider.
 * It serves decisions before a call, such as the cost limit. The provider's reply
 * holds the real count.
 */
export function estimateTokens({ text }) {
  return Math.ceil((text ?? '').length / CHARS_PER_TOKEN);
}
