// Centralized model configuration: every model Aparture offers, and the model
// each step uses by default. MODELS and STAGE_MODELS below are the only
// places a model id or price is written in application code; the registry, the
// Settings lists and the default config are all built from them. Update them
// alongside docs/concepts/model-selection.md and docs/getting-started/
// api-keys*.md (tests/unit/modelTables.test.js compares the two).

// One entry per model, best first within each provider.
//
// `id` is the user-facing id that saved configs hold; `apiId` is what the
// provider receives.
//
// `role` is how Aparture uses the model, following the provider's own
// model-choice page (sources and dates: docs/concepts/model-selection.md):
//   'flagship' — the strongest choice, for the stages that matter most
//   'main'     — recommended for most work
//   'small'    — for high-volume, simple calls
//   'backup'   — a substitute for another model here, marked "(backup)" in
//                Settings
//
// `inputPerMTok` / `outputPerMTok` are USD per million tokens, list price,
// snapshot 2026-12-25. `null` means the price was not verifiable at snapshot
// time — never guess. A `promo` block ({inputPerMTok, outputPerMTok, until})
// carries a time-boxed price the provider has published with an end date;
// effectivePricing() applies it until `until` (inclusive) and falls back to
// list price after, so cost estimates don't silently go stale.
//
// `longPrompt` ({above, factor}): a call whose prompt holds more than `above`
// tokens bills all its tokens at `factor` times these prices.
//
// Anthropic entries only:
// - `cachedInputPerMTok` is the price of a prompt-cache read. Anthropic
//   reports cache reads outside input_tokens, so cost tracking adds them at
//   this rate; the discount differs by model.
// - `supportsAdaptiveThinking`: whether the API model accepts
//   `thinking: {type: 'adaptive'}`. The Anthropic adapter reads it through
//   supportsAdaptiveThinkingByApiId below.
//
// Google entries only:
// - `gemini4`: whether the model follows the Gemini 4 request rules. The
//   Google adapter then turns off paid prompt-cache writes (see
//   buildGoogleRequest).
const MODELS = [
  // Anthropic. Fable 5.2 and Opus 5.6 require 30-day data retention on the
  // org; under zero data retention every request 400s, and Opus 5.5 is the
  // substitute that still works.
  {
    id: 'claude-fable-5.2',
    apiId: 'claude-fable-5-2',
    name: 'Claude Fable 5.2',
    provider: 'Anthropic',
    role: 'flagship',
    supportsAdaptiveThinking: true,
    inputPerMTok: 8,
    outputPerMTok: 40,
    cachedInputPerMTok: 0.2,
  },
  {
    id: 'claude-opus-5.6',
    apiId: 'claude-opus-5-6',
    name: 'Claude Opus 5.6',
    provider: 'Anthropic',
    role: 'main',
    supportsAdaptiveThinking: true,
    inputPerMTok: 4,
    outputPerMTok: 20,
    cachedInputPerMTok: 0.2,
  },
  {
    id: 'claude-sonnet-5.6',
    apiId: 'claude-sonnet-5-6',
    name: 'Claude Sonnet 5.6',
    provider: 'Anthropic',
    role: 'main',
    supportsAdaptiveThinking: true,
    inputPerMTok: 2,
    outputPerMTok: 10,
    cachedInputPerMTok: 0.1,
  },
  {
    id: 'claude-haiku-5.5',
    apiId: 'claude-haiku-5-5',
    name: 'Claude Haiku 5.5',
    provider: 'Anthropic',
    role: 'small',
    supportsAdaptiveThinking: true,
    inputPerMTok: 0.1,
    outputPerMTok: 0.5,
    cachedInputPerMTok: 0.01,
    longPrompt: { above: 100_000, factor: 5 },
  },
  {
    id: 'claude-opus-5.5',
    apiId: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    provider: 'Anthropic',
    role: 'backup',
    supportsAdaptiveThinking: true,
    inputPerMTok: 4,
    outputPerMTok: 20,
    cachedInputPerMTok: 0.2,
  },

  // OpenAI. Prices are for prompts up to 272K tokens; longer ones bill 2x
  // input, 1.5x output.
  {
    id: 'gpt-6.3-astra',
    apiId: 'gpt-6.3-astra',
    name: 'OpenAI GPT-6.3 Astra',
    provider: 'OpenAI',
    role: 'flagship',
    inputPerMTok: 8,
    outputPerMTok: 40,
  },
  {
    id: 'gpt-6.2-sol',
    apiId: 'gpt-6.2-sol',
    name: 'OpenAI GPT-6.2 Sol',
    provider: 'OpenAI',
    role: 'main',
    inputPerMTok: 2,
    outputPerMTok: 10,
  },
  {
    id: 'gpt-6.1-terra',
    apiId: 'gpt-6.1-terra',
    name: 'OpenAI GPT-6.1 Terra',
    provider: 'OpenAI',
    role: 'main',
    inputPerMTok: 1,
    outputPerMTok: 5,
  },
  {
    id: 'gpt-6-luna',
    apiId: 'gpt-6-luna',
    name: 'OpenAI GPT-6 Luna',
    provider: 'OpenAI',
    role: 'small',
    inputPerMTok: 0.1,
    outputPerMTok: 0.5,
  },

  // Google. Neon and Carbon are paid tier only. Helium and Hydrogen are on the
  // free tier too, with a daily request limit too low for a normal run.
  {
    id: 'gemini-4-neon',
    apiId: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    provider: 'Google',
    role: 'flagship',
    gemini4: true,
    inputPerMTok: 3,
    outputPerMTok: 15,
  },
  {
    id: 'gemini-helium',
    apiId: 'gemini-helium',
    name: 'Gemini Helium',
    provider: 'Google',
    role: 'main',
    gemini4: true,
    inputPerMTok: 1.5,
    outputPerMTok: 7.5,
  },
  {
    id: 'gemini-4-carbon',
    apiId: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    provider: 'Google',
    role: 'backup',
    gemini4: true,
    inputPerMTok: 4,
    outputPerMTok: 20,
  },
  {
    id: 'gemini-4-hydrogen',
    apiId: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    provider: 'Google',
    role: 'backup',
    gemini4: true,
    inputPerMTok: 1.5,
    outputPerMTok: 7.5,
  },

  // xAI has no low-cost model; 4.3 takes the 'small' role as the cheaper of the
  // two. Its long-prompt price starts at exactly 200K tokens.
  {
    id: 'grok-4.7',
    apiId: 'grok-4.7',
    name: 'Grok 4.7',
    provider: 'xAI',
    role: 'main',
    inputPerMTok: 2,
    outputPerMTok: 6,
    longPrompt: { above: 199_999, factor: 2 },
  },
  {
    id: 'grok-4.3',
    apiId: 'grok-4.3',
    name: 'Grok 4.3',
    provider: 'xAI',
    role: 'small',
    inputPerMTok: 1.25,
    outputPerMTok: 2.5,
    longPrompt: { above: 199_999, factor: 2 },
  },

  // OpenRouter passes each request on to a company that hosts the model, at that
  // company's price. The prices here feed the estimates before a call, and the
  // cost after a run is the amount OpenRouter reports. The hosts of DeepSeek V4.1
  // Flash ask different prices, so its entry holds DeepSeek's own.
  // `reasoningEffort` marks a model that takes one. Other models work by name (see
  // NAMED_MODELS below).
  {
    id: 'openrouter/meta/muse-spark-1.3',
    apiId: 'meta/muse-spark-1.3',
    name: 'Muse Spark 1.3 (OpenRouter)',
    provider: 'OpenRouter',
    role: 'main',
    inputPerMTok: 1.25,
    outputPerMTok: 4.25,
    reasoningEffort: true,
  },
  {
    id: 'openrouter/deepseek/deepseek-v4.1-flash-1214',
    apiId: 'deepseek/deepseek-v4.1-flash-1214',
    name: 'DeepSeek V4.1 Flash (OpenRouter)',
    provider: 'OpenRouter',
    role: 'main',
    inputPerMTok: 0.15,
    outputPerMTok: 0.6,
  },
  {
    id: 'openrouter/meta/muse-ember-1.1',
    apiId: 'meta/muse-ember-1.1',
    name: 'Muse Ember 1.1 (OpenRouter)',
    provider: 'OpenRouter',
    role: 'small',
    inputPerMTok: 0.07,
    outputPerMTok: 0.35,
    reasoningEffort: true,
  },
];

// The model that each step of a run takes by default, by provider. The writing model
// also writes the podcast. Checking takes another model than the writer's where the
// provider has one, because it finds more.
const STAGE_MODELS = {
  Google: {
    grading: 'gemini-helium',
    ranking: 'gemini-helium',
    reading: 'gemini-helium',
    writing: 'gemini-helium',
    checking: 'gemini-helium',
  },
  Anthropic: {
    grading: 'claude-sonnet-5.6',
    ranking: 'claude-opus-5.6',
    reading: 'claude-opus-5.6',
    writing: 'claude-opus-5.6',
    checking: 'claude-sonnet-5.6',
  },
  OpenAI: {
    grading: 'gpt-6.2-sol',
    ranking: 'gpt-6.2-sol',
    reading: 'gpt-6.2-sol',
    writing: 'gpt-6.2-sol',
    checking: 'gpt-6.2-sol',
  },
  xAI: {
    grading: 'grok-4.7',
    ranking: 'grok-4.7',
    reading: 'grok-4.7',
    writing: 'grok-4.7',
    checking: 'grok-4.7',
  },
  OpenRouter: {
    grading: 'openrouter/meta/muse-spark-1.3',
    ranking: 'openrouter/meta/muse-spark-1.3',
    reading: 'openrouter/meta/muse-spark-1.3',
    writing: 'openrouter/meta/muse-spark-1.3',
    checking: 'openrouter/meta/muse-spark-1.3',
  },
};

// The same entries as a lookup by user-facing id, for the server and the cost
// estimates, and as an ordered list, for the Settings menus.
const MODEL_REGISTRY = Object.fromEntries(MODELS.map((model) => [model.id, model]));
const AVAILABLE_MODELS = MODELS;

// Models that the user names in .env.local. Their id is the prefix and the name
// that the service knows the model by, so the id alone says where a call goes.
const NAMED_MODELS = {
  'openrouter/': {
    provider: 'OpenRouter',
    label: 'OpenRouter',
    inputPerMTok: null,
    outputPerMTok: null,
  },
  'own-server/': {
    provider: 'Own-server',
    label: 'your server',
    inputPerMTok: 0,
    outputPerMTok: 0,
  },
};

/** The entry of a model the user can pick: registered, or named in .env.local. */
const getModel = (modelId) => {
  if (Object.hasOwn(MODEL_REGISTRY, String(modelId))) return MODEL_REGISTRY[modelId];
  const prefix = Object.keys(NAMED_MODELS).find((p) => String(modelId).startsWith(p));
  const apiId = prefix && modelId.slice(prefix.length);
  if (!apiId) return undefined;
  const { label, ...entry } = NAMED_MODELS[prefix];
  return { ...entry, id: modelId, apiId, name: `${apiId} (${label})` };
};

// Provider for a user-facing model id ('Anthropic', 'OpenAI', 'Google', 'xAI',
// 'OpenRouter' or 'Own-server'), or null when the id is unknown.
const providerForModel = (modelId) => {
  return getModel(modelId)?.provider ?? null;
};

// The provider name that routes take, such as 'openai'. Rate limits are kept under
// it, so the routes and the client must both get it here: a client that worked out
// another name would wait on a barrier that no route ever signals.
const providerKeyForModel = (modelId) => (providerForModel(modelId) ?? 'Google').toLowerCase();

// Registry entry for the API model id an adapter receives, or undefined for an
// unregistered id (smoke-script overrides, raw apiIds). Scans at call time
// rather than precomputing so registry edits (including test fixtures) are
// always reflected.
const registryEntryByApiId = (apiId) =>
  Object.values(MODEL_REGISTRY).find((m) => m.apiId === apiId);

// Adaptive-thinking capability lookup keyed by API model id, with the
// user-facing registry key accepted as a fallback for callers that pass ids
// straight through unresolved. Returns `true`/`false` when the id is
// registered, `undefined` when it is not — callers
// (lib/llm/structured/anthropic.js) fall back to version-parsing heuristics
// for unregistered ids.
const supportsAdaptiveThinkingByApiId = (apiId) =>
  (registryEntryByApiId(apiId) ?? MODEL_REGISTRY[apiId])?.supportsAdaptiveThinking;

// Effective per-MTok prices for a registry entry on a given date: the promo
// price while it runs (through `until`, inclusive, compared as YYYY-MM-DD in
// UTC), the list price otherwise. Returns null when the entry has no
// verifiable list price.
const effectivePricing = (entry, now = new Date()) => {
  if (!entry) return null;
  if (typeof entry.inputPerMTok !== 'number' || typeof entry.outputPerMTok !== 'number') {
    return null;
  }
  const today = now.toISOString().slice(0, 10);
  const promo = entry.promo;
  if (promo && typeof promo.until === 'string' && today <= promo.until) {
    return { inputPerMTok: promo.inputPerMTok, outputPerMTok: promo.outputPerMTok, promo: true };
  }
  return { inputPerMTok: entry.inputPerMTok, outputPerMTok: entry.outputPerMTok, promo: false };
};

export {
  AVAILABLE_MODELS,
  effectivePricing,
  getModel,
  MODEL_REGISTRY,
  providerForModel,
  providerKeyForModel,
  registryEntryByApiId,
  STAGE_MODELS,
  supportsAdaptiveThinkingByApiId,
};
