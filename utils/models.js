// Centralized model configuration: every model Aparture offers, and the model
// each stage uses by default. MODELS and STAGE_MODELS below are the only
// places a model id or price is written in application code; the registry, the
// Settings lists and the default config are all built from them. Update them
// alongside docs/concepts/model-selection.md and docs/getting-started/
// api-keys*.md (tests/unit/modelTables.test.js compares the two).

// One entry per model, best first within each provider.
//
// `id` is the user-facing id that saved configs hold; `apiId` is what the
// provider receives. Superseded ids move to RETIRED_MODEL_REMAP in
// hooks/useAnalyzerPersistence.js so saved configs migrate.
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
//   Google adapter then turns off paid prompt-cache writes and asks for the
//   PDF text layer explicitly (see buildGoogleRequest).
// - `minThinkingLevel`: the lowest thinking level the model accepts, used by
//   the filter and quick-summary stages. The other stages send no level and
//   get the model's own default.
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
    description:
      "Anthropic's most capable model. Costs twice as much as Opus 5.6 and requires 30-day data retention on your organization",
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
    description:
      "Anthropic's suggested starting point for most work: careful reading and long analytical writing. Requires 30-day data retention on your organization",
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
    description: 'Faster than Opus 5.6 at half the price, with no data retention requirement',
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
    description: "Anthropic's model for high-volume work such as filtering and summaries",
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
    description:
      'The Opus before 5.6, at the same price. Use it if your organization has zero data retention',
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
    description: "OpenAI's most capable model. Costs four times as much as GPT-6.2 Sol",
  },
  {
    id: 'gpt-6.2-sol',
    apiId: 'gpt-6.2-sol',
    name: 'OpenAI GPT-6.2 Sol',
    provider: 'OpenAI',
    role: 'main',
    inputPerMTok: 2,
    outputPerMTok: 10,
    description: "OpenAI's recommended model for everyday work",
  },
  {
    id: 'gpt-6.1-terra',
    apiId: 'gpt-6.1-terra',
    name: 'OpenAI GPT-6.1 Terra',
    provider: 'OpenAI',
    role: 'main',
    inputPerMTok: 1,
    outputPerMTok: 5,
    description: 'Faster than GPT-6.2 Sol at half the price',
  },
  {
    id: 'gpt-6-luna',
    apiId: 'gpt-6-luna',
    name: 'OpenAI GPT-6 Luna',
    provider: 'OpenAI',
    role: 'small',
    inputPerMTok: 0.1,
    outputPerMTok: 0.5,
    description: "OpenAI's model for high-volume work such as filtering and summaries",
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
    minThinkingLevel: 'low',
    inputPerMTok: 3,
    outputPerMTok: 15,
    description: 'Reasons more deeply than Helium at twice the price. Paid tier only',
  },
  {
    id: 'gemini-helium',
    apiId: 'gemini-helium',
    name: 'Gemini Helium',
    provider: 'Google',
    role: 'main',
    gemini4: true,
    minThinkingLevel: 'minimal',
    inputPerMTok: 1.5,
    outputPerMTok: 7.5,
    description: "Google's general-purpose model for documents and high-volume work",
  },
  {
    id: 'gemini-4-carbon',
    apiId: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    provider: 'Google',
    role: 'backup',
    gemini4: true,
    minThinkingLevel: 'low',
    inputPerMTok: 4,
    outputPerMTok: 20,
    description:
      'Substitute for Neon: built for long background reasoning, slower and more expensive. Paid tier only',
  },
  {
    id: 'gemini-4-hydrogen',
    apiId: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    provider: 'Google',
    role: 'backup',
    gemini4: true,
    minThinkingLevel: 'low',
    inputPerMTok: 1.5,
    outputPerMTok: 7.5,
    description: 'Substitute for Helium, which replaced it at the same price',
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
    description: "xAI's most capable model, recommended for all text work. Always reasons",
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
    description:
      'Lower-priced Grok that reasons less. Small Claude and GPT models cost less for filtering and summaries',
  },

  // OpenRouter passes each request on to a company that hosts the model, at that
  // company's price. The prices here feed the estimates before a run, and the
  // cost after a run is the amount OpenRouter reports. The hosts of DeepSeek V4.1
  // Flash ask different prices, so its entry holds DeepSeek's own.
  // `reasoningEffort` marks a model that takes one. Every model listed here must
  // read images, because lib/llm/structured/chatCompletions.js sends them. Other
  // models work by name (see NAMED_MODELS below).
  {
    id: 'openrouter/meta/muse-spark-1.3',
    apiId: 'meta/muse-spark-1.3',
    name: 'Muse Spark 1.3 (OpenRouter)',
    provider: 'OpenRouter',
    role: 'main',
    inputPerMTok: 1.25,
    outputPerMTok: 4.25,
    reasoningEffort: true,
    description: "Meta's general model, through OpenRouter",
  },
  {
    id: 'openrouter/deepseek/deepseek-v4.1-flash-1214',
    apiId: 'deepseek/deepseek-v4.1-flash-1214',
    name: 'DeepSeek V4.1 Flash (OpenRouter)',
    provider: 'OpenRouter',
    role: 'main',
    inputPerMTok: 0.15,
    outputPerMTok: 0.6,
    description:
      'Open model that many companies host, at a low price. OpenRouter picks the host for each call',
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
    description: "Meta's model for high-volume work such as filtering and summaries",
  },
];

// The model each stage uses when one provider runs the whole pipeline, keyed
// by config slot (`notebookLMModel` lives in the store's notebookLM slice).
// The Google column is what a fresh install gets.
const STAGE_MODELS = {
  Google: {
    filterModel: 'gemini-helium',
    scoringModel: 'gemini-helium',
    postProcessingModel: 'gemini-helium',
    pdfModel: 'gemini-helium',
    quickSummaryModel: 'gemini-helium',
    briefingModel: 'gemini-helium',
    notebookLMModel: 'gemini-helium',
  },
  Anthropic: {
    filterModel: 'claude-haiku-5.5',
    scoringModel: 'claude-sonnet-5.6',
    postProcessingModel: 'claude-sonnet-5.6',
    pdfModel: 'claude-opus-5.6',
    quickSummaryModel: 'claude-haiku-5.5',
    briefingModel: 'claude-opus-5.6',
    notebookLMModel: 'claude-opus-5.6',
  },
  OpenAI: {
    filterModel: 'gpt-6-luna',
    scoringModel: 'gpt-6.2-sol',
    postProcessingModel: 'gpt-6.2-sol',
    pdfModel: 'gpt-6.2-sol',
    quickSummaryModel: 'gpt-6-luna',
    briefingModel: 'gpt-6.2-sol',
    notebookLMModel: 'gpt-6.2-sol',
  },
  xAI: {
    filterModel: 'grok-4.3',
    scoringModel: 'grok-4.7',
    postProcessingModel: 'grok-4.7',
    pdfModel: 'grok-4.7',
    quickSummaryModel: 'grok-4.3',
    briefingModel: 'grok-4.7',
    notebookLMModel: 'grok-4.7',
  },
  OpenRouter: {
    filterModel: 'openrouter/meta/muse-ember-1.1',
    scoringModel: 'openrouter/meta/muse-spark-1.3',
    postProcessingModel: 'openrouter/meta/muse-spark-1.3',
    pdfModel: 'openrouter/meta/muse-spark-1.3',
    quickSummaryModel: 'openrouter/meta/muse-ember-1.1',
    briefingModel: 'openrouter/meta/muse-spark-1.3',
    notebookLMModel: 'openrouter/meta/muse-spark-1.3',
  },
};

// The default for every slot on a fresh install, and the fallback wherever a
// request or a saved session names no usable model.
const DEFAULT_STAGE_MODELS = STAGE_MODELS.Google;
const DEFAULT_MODEL_ID = DEFAULT_STAGE_MODELS.briefingModel;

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
    description:
      'Named in .env.local. It reads the text of a paper without its figures, and its cost shows after the run',
  },
  'own-server/': {
    provider: 'Own-server',
    label: 'your server',
    inputPerMTok: 0,
    outputPerMTok: 0,
    description: 'Runs at the address in .env.local. Aparture counts its cost as $0',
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

// Export for both CommonJS and ES modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    AVAILABLE_MODELS,
    DEFAULT_MODEL_ID,
    DEFAULT_STAGE_MODELS,
    effectivePricing,
    getModel,
    MODEL_REGISTRY,
    providerForModel,
    providerKeyForModel,
    registryEntryByApiId,
    STAGE_MODELS,
    supportsAdaptiveThinkingByApiId,
  };
}

// ES module exports
export {
  AVAILABLE_MODELS,
  DEFAULT_MODEL_ID,
  DEFAULT_STAGE_MODELS,
  effectivePricing,
  getModel,
  MODEL_REGISTRY,
  providerForModel,
  providerKeyForModel,
  registryEntryByApiId,
  STAGE_MODELS,
  supportsAdaptiveThinkingByApiId,
};
