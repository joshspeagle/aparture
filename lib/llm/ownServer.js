// The user's own model server, or any service that takes OpenAI's Chat
// Completions requests, as set in .env.local. Server-only.

/** The names in a comma-separated setting. */
export const listSetting = (value) =>
  (value ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);

/** A whole number, or null for anything else. */
const wholeNumber = (value) => (/^\d+$/.test(value) ? Number(value) : null);

/**
 * The address comes from the server's settings alone, so no request can point
 * the server, or the key, somewhere else.
 *
 * @returns {{ baseUrl: string, apiKey?: string, context: number, maxImages: number }
 *   | { error: string }}
 *   `baseUrl` has no slash at the end. `context` is the longest prompt and reply
 *   the server holds, in tokens. `maxImages` is the number of page pictures sent
 *   with a PDF.
 */
export function readOwnServer() {
  const address = process.env.APARTURE_LLM_URL?.trim();
  if (!address) {
    return { error: 'no model server: set APARTURE_LLM_URL in .env.local and restart the server' };
  }
  const url = URL.canParse(address) ? new URL(address) : null;
  if (!/^https?:$/.test(url?.protocol) || url.username || url.password || url.search || url.hash) {
    return {
      error:
        'APARTURE_LLM_URL must look like http://localhost:11434/v1, with any key in APARTURE_LLM_KEY',
    };
  }
  // Not guessed, because a server can cut a longer prompt without an error.
  const context = wholeNumber(process.env.APARTURE_LLM_CONTEXT?.trim());
  if (!context) {
    return {
      error:
        'APARTURE_LLM_CONTEXT must be the context length that your model server runs with, as a whole number of tokens such as 32768',
    };
  }
  const maxImages = wholeNumber(process.env.APARTURE_LLM_IMAGES?.trim() || '0');
  if (maxImages === null) {
    return { error: 'APARTURE_LLM_IMAGES must be a whole number of pages such as 20' };
  }
  return {
    baseUrl: (url.origin + url.pathname).replace(/\/+$/, ''),
    apiKey: process.env.APARTURE_LLM_KEY?.trim() || undefined,
    context,
    maxImages,
  };
}
