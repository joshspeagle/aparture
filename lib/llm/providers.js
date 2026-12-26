// `lightThinking`: the adapter can ask a model to reason less, which the filter
// and quick-summary routes want.
export const PROVIDERS = {
  anthropic: {
    apiKeyEnv: 'CLAUDE_API_KEY',
    baseUrl: 'https://api.anthropic.com/v1/messages',
    apiKeyHeader: 'x-api-key',
    extraHeaders: { 'anthropic-version': '2023-06-01' },
  },
  openai: {
    apiKeyEnv: 'OPENAI_API_KEY',
    baseUrl: 'https://api.openai.com/v1/chat/completions',
    apiKeyHeader: 'Authorization',
    apiKeyPrefix: 'Bearer ',
  },
  google: {
    apiKeyEnv: 'GOOGLE_AI_API_KEY',
    // Gemini uses per-model URLs; the adapter builds the final URL. The key
    // travels in a header rather than the `?key=` query parameter so it
    // stays out of URLs, proxy logs and error messages.
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
    apiKeyHeader: 'x-goog-api-key',
    lightThinking: true,
  },
  xai: {
    apiKeyEnv: 'XAI_API_KEY',
    baseUrl: 'https://api.grok.com/v1/responses',
    apiKeyHeader: 'Authorization',
    apiKeyPrefix: 'Bearer ',
  },
  openrouter: {
    apiKeyEnv: 'OPENROUTER_API_KEY',
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    apiKeyHeader: 'Authorization',
    apiKeyPrefix: 'Bearer ',
    lightThinking: true,
  },
  // The user's own server: its address and optional key are read for each call
  // (lib/llm/ownServer.js).
  'own-server': {
    apiKeyHeader: 'Authorization',
    apiKeyPrefix: 'Bearer ',
  },
  // Speech only.
  elevenlabs: {
    apiKeyEnv: 'ELEVENLABS_API_KEY',
    baseUrl: 'https://api.elevenlabs.io/v1/text-to-dialogue',
    apiKeyHeader: 'xi-api-key',
  },
  // Speech only. The caller passes the address, from APARTURE_SPEECH_URL.
  'speech-service': { apiKeyHeader: 'Authorization', apiKeyPrefix: 'Bearer ' },
};

export function getProviderConfig(provider) {
  const cfg = PROVIDERS[provider];
  if (!cfg) throw new Error(`Unknown provider: ${provider}`);
  return cfg;
}
