// Services that the user runs or rents, as set in .env.local: the model server,
// which takes OpenAI's Chat Completions requests, and the address and key that
// the podcast's speech service reads the same way. Server-only.

/** The names in a comma-separated setting. */
export const listSetting = (value) =>
  (value ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);

/** A whole number, or null for anything else. */
const wholeNumber = (value) => (/^\d+$/.test(value) ? Number(value) : null);

/**
 * The address and key of a service that the user runs or rents. They come from the
 * server's settings alone, so no request can point the server, or the key,
 * somewhere else.
 *
 * @param {{ service: string, setting: string, keySetting: string, example: string }} names
 *   `service` is what an error calls it, such as "model server"
 * @returns {{ baseUrl: string, apiKey?: string } | { error: string }} `baseUrl` has no slash at the end
 */
export function readAddress({ service, setting, keySetting, example }) {
  const address = process.env[setting]?.trim();
  if (!address) {
    return { error: `no ${service}: set ${setting} in .env.local and restart the server` };
  }
  const url = URL.canParse(address) ? new URL(address) : null;
  if (!/^https?:$/.test(url?.protocol) || url.username || url.password || url.search || url.hash) {
    return { error: `${setting} must look like ${example}, with any key in ${keySetting}` };
  }
  return {
    baseUrl: (url.origin + url.pathname).replace(/\/+$/, ''),
    apiKey: process.env[keySetting]?.trim() || undefined,
  };
}

/**
 * @returns {{ baseUrl: string, apiKey?: string, context: number, maxImages: number }
 *   | { error: string }}
 *   `context` is the longest prompt and reply the server holds, in tokens.
 *   `maxImages` is the number of page pictures sent with a PDF.
 */
export function readOwnServer() {
  const { error, baseUrl, apiKey } = readAddress({
    service: 'model server',
    setting: 'APARTURE_LLM_URL',
    keySetting: 'APARTURE_LLM_KEY',
    example: 'http://localhost:11434/v1',
  });
  if (error) return { error };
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
    baseUrl,
    apiKey,
    context,
    maxImages,
  };
}
