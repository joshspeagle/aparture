// Checks the model table in utils/models.js: the fields every entry needs,
// the per-provider stage table, and that ids removed from the registry have a
// replacement for saved configs.

import { describe, it, expect } from 'vitest';
import {
  MODEL_REGISTRY,
  AVAILABLE_MODELS,
  DEFAULT_MODEL_ID,
  DEFAULT_STAGE_MODELS,
  STAGE_MODELS,
  effectivePricing,
  getModel,
  supportsAdaptiveThinkingByApiId,
} from '../../../utils/models.js';
import { RETIRED_MODEL_REMAP } from '../../../hooks/useAnalyzerPersistence.js';

describe('utils/models.js — model table', () => {
  it('has no duplicate ids or API ids', () => {
    for (const key of ['id', 'apiId']) {
      const values = AVAILABLE_MODELS.map((m) => m[key]);
      expect(new Set(values).size, key).toBe(values.length);
    }
  });
});

describe('utils/models.js — STAGE_MODELS', () => {
  it("fills the same slots for every provider, with that provider's own models", () => {
    const slots = Object.keys(DEFAULT_STAGE_MODELS).sort();
    for (const [provider, stages] of Object.entries(STAGE_MODELS)) {
      expect(Object.keys(stages).sort(), provider).toEqual(slots);
      for (const [slot, id] of Object.entries(stages)) {
        expect(MODEL_REGISTRY[id]?.provider, `${provider} ${slot}`).toBe(provider);
        expect(MODEL_REGISTRY[id].role, `${provider} ${slot}`).not.toBe('backup');
      }
    }
  });
});

describe('utils/models.js — per-entry required fields', () => {
  it('every registry entry has a non-empty apiId and a known provider', () => {
    const knownProviders = new Set(['Anthropic', 'OpenAI', 'Google', 'xAI', 'OpenRouter']);
    for (const [id, entry] of Object.entries(MODEL_REGISTRY)) {
      expect(typeof entry.apiId, `apiId missing for "${id}"`).toBe('string');
      expect(entry.apiId.length, `apiId empty for "${id}"`).toBeGreaterThan(0);
      expect(knownProviders.has(entry.provider), `unknown provider for "${id}"`).toBe(true);
    }
  });

  it('every registry entry has explicit pricing fields (number or explicit null, never guessed)', () => {
    for (const [id, entry] of Object.entries(MODEL_REGISTRY)) {
      for (const field of ['inputPerMTok', 'outputPerMTok']) {
        expect(field in entry, `${field} absent for "${id}" — set a value or explicit null`).toBe(
          true
        );
        const value = entry[field];
        const ok = value === null || (typeof value === 'number' && value > 0);
        expect(ok, `${field} for "${id}" must be a positive number or null (got ${value})`).toBe(
          true
        );
      }
    }
  });

  it('every Anthropic registry entry declares supportsAdaptiveThinking; non-Anthropic entries omit it', () => {
    // The Anthropic adapter's thinking gate is registry-driven
    // (lib/llm/structured/anthropic.js): a missing flag on an Anthropic entry
    // would silently push that model onto the version-regex fallback. The
    // flag is meaningless for other providers, so they must omit it (see the
    // MODEL_REGISTRY header comment).
    for (const [id, entry] of Object.entries(MODEL_REGISTRY)) {
      if (entry.provider === 'Anthropic') {
        expect(
          typeof entry.supportsAdaptiveThinking,
          `supportsAdaptiveThinking missing (or non-boolean) for Anthropic entry "${id}"`
        ).toBe('boolean');
      } else {
        expect(
          'supportsAdaptiveThinking' in entry,
          `supportsAdaptiveThinking must be omitted on non-Anthropic entry "${id}"`
        ).toBe(false);
      }
    }
  });

  it('every Google registry entry declares its Gemini request flags; other providers omit them', () => {
    // A missing gemini4 would send a Gemini 4 model through Google's defaults:
    // paid cache writes, and no PDF text layer on Helium. A missing
    // minThinkingLevel would leave the filter at the model's full thinking.
    for (const [id, entry] of Object.entries(MODEL_REGISTRY)) {
      const expected = entry.provider === 'Google';
      expect(typeof entry.gemini4 === 'boolean', `gemini4 for "${id}"`).toBe(expected);
      expect(
        ['minimal', 'low'].includes(entry.minThinkingLevel),
        `minThinkingLevel for "${id}"`
      ).toBe(expected);
    }
  });

  it('every Anthropic registry entry carries a cache-read price below its input price', () => {
    for (const [id, entry] of Object.entries(MODEL_REGISTRY)) {
      if (entry.provider === 'Anthropic') {
        expect(entry.cachedInputPerMTok, id).toBeGreaterThan(0);
        expect(entry.cachedInputPerMTok, id).toBeLessThan(entry.inputPerMTok);
      } else {
        expect('cachedInputPerMTok' in entry, id).toBe(false);
      }
    }
  });

  it('every entry carries what Settings shows: a name, a description and a known role', () => {
    for (const model of AVAILABLE_MODELS) {
      expect(model.name, model.id).toEqual(expect.any(String));
      expect(model.description, model.id).toEqual(expect.any(String));
      expect(['flagship', 'main', 'small', 'backup'], model.id).toContain(model.role);
    }
  });
});

describe('utils/models.js — supportsAdaptiveThinkingByApiId', () => {
  it('resolves registered Anthropic apiIds to their flag', () => {
    expect(supportsAdaptiveThinkingByApiId('claude-opus-5-5')).toBe(true);
    expect(supportsAdaptiveThinkingByApiId('claude-sonnet-5-6')).toBe(true);
    expect(supportsAdaptiveThinkingByApiId('claude-haiku-5-5')).toBe(true);
  });

  it('accepts dotted user-facing registry keys as a fallback', () => {
    // 'claude-opus-5.5' is a registry KEY whose apiId is 'claude-opus-5-5';
    // callers occasionally pass the user-facing form straight through.
    expect(supportsAdaptiveThinkingByApiId('claude-opus-5.5')).toBe(true);
  });

  it('returns undefined for unregistered ids so callers can fall back', () => {
    expect(supportsAdaptiveThinkingByApiId('claude-haiku-4-5')).toBeUndefined();
    expect(supportsAdaptiveThinkingByApiId('claude-opus-4-5')).toBeUndefined();
    expect(supportsAdaptiveThinkingByApiId('gpt-5.6-sol')).toBeUndefined();
    expect(supportsAdaptiveThinkingByApiId('')).toBeUndefined();
    expect(supportsAdaptiveThinkingByApiId(undefined)).toBeUndefined();
  });
});

describe('utils/models.js — DEFAULT_MODEL_ID', () => {
  it('is a registered model', () => {
    expect(MODEL_REGISTRY[DEFAULT_MODEL_ID]).toBeDefined();
  });
});

describe('utils/models.js — promo pricing', () => {
  it('every promo block is well-formed and cheaper than list price', () => {
    for (const [id, entry] of Object.entries(MODEL_REGISTRY)) {
      if (!entry.promo) continue;
      expect(entry.promo.until, `promo.until for "${id}"`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.promo.inputPerMTok).toBeLessThanOrEqual(entry.inputPerMTok);
      expect(entry.promo.outputPerMTok).toBeLessThanOrEqual(entry.outputPerMTok);
    }
  });

  it('applies the promo price through its end date and list price after', () => {
    const entry = {
      inputPerMTok: 4,
      outputPerMTok: 20,
      promo: { inputPerMTok: 2, outputPerMTok: 10, until: '2026-11-30' },
    };
    expect(effectivePricing(entry, new Date('2026-11-30T23:00:00Z'))).toEqual({
      inputPerMTok: 2,
      outputPerMTok: 10,
      promo: true,
    });
    expect(effectivePricing(entry, new Date('2026-12-01T00:00:00Z'))).toEqual({
      inputPerMTok: 4,
      outputPerMTok: 20,
      promo: false,
    });
    expect(effectivePricing({ inputPerMTok: null, outputPerMTok: 1 })).toBeNull();
    expect(effectivePricing(undefined)).toBeNull();
  });
});

describe('RETIRED_MODEL_REMAP', () => {
  it('maps only unregistered ids, and only to registered ones', () => {
    for (const [from, to] of Object.entries(RETIRED_MODEL_REMAP)) {
      expect(
        MODEL_REGISTRY[from],
        `"${from}" is still registered; drop it from the remap`
      ).toBeUndefined();
      expect(MODEL_REGISTRY[to], `"${from}" maps to unregistered "${to}"`).toBeDefined();
    }
  });
});

describe('utils/models.js: models named in .env.local', () => {
  it('builds an entry from the id', () => {
    expect(getModel('own-server/qwen3.8:27b')).toMatchObject({
      id: 'own-server/qwen3.8:27b',
      apiId: 'qwen3.8:27b',
      name: 'qwen3.8:27b (your server)',
      provider: 'Own-server',
      inputPerMTok: 0,
    });
    expect(getModel('openrouter/z-ai/glm-5.4')).toMatchObject({
      apiId: 'z-ai/glm-5.4',
      provider: 'OpenRouter',
      inputPerMTok: null,
    });
  });

  it('prefers a registered entry and knows no other id', () => {
    expect(getModel('openrouter/meta/muse-ember-1.1').inputPerMTok).toBe(0.07);
    for (const id of ['own-server/', 'other/x', 'constructor', undefined, null]) {
      expect(getModel(id), String(id)).toBeUndefined();
    }
  });
});
