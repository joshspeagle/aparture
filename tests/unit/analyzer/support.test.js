// providerKeyForModel must land on the SAME barrier key the routes signal on
// a 429, and the briefing and the podcast name their provider with it. An
// unknown id counts as Google's, as it does in the routes.

import { describe, it, expect } from 'vitest';
import { providerForModel, providerKeyForModel, MODEL_REGISTRY } from '../../../utils/models.js';

describe('providerForModel (utils/models.js)', () => {
  it('returns the registry provider for registered ids', () => {
    expect(providerForModel('claude-haiku-5.5')).toBe('Anthropic');
    expect(providerForModel('gemini-helium')).toBe('Google');
    expect(providerForModel('gpt-6-luna')).toBe('OpenAI');
  });

  it('returns null for unregistered ids', () => {
    expect(providerForModel('claude-opus-4.5')).toBeNull(); // retired 2026-07
    expect(providerForModel('totally-made-up')).toBeNull();
    expect(providerForModel(undefined)).toBeNull();
  });
});

describe('providerKeyForModel (utils/models.js)', () => {
  it('lowercases the registry provider for registered ids', () => {
    expect(providerKeyForModel('claude-haiku-5.5')).toBe('anthropic');
    expect(providerKeyForModel('gemini-helium')).toBe('google');
    expect(providerKeyForModel('gpt-6-luna')).toBe('openai');
    expect(providerKeyForModel('own-server/qwen3.8:27b')).toBe('own-server');
    expect(providerKeyForModel('openrouter/z-ai/glm-5.4')).toBe('openrouter');
  });

  it("falls back to 'google' for unregistered ids — matching the routes' ?? 'Google'", () => {
    // Even provider-suggestive prefixes must NOT be inferred: the route the
    // request actually hits treats an unregistered id as Google, and the
    // barrier key has to match what parseRouteError will signal.
    expect(MODEL_REGISTRY['claude-imaginary-9']).toBeUndefined();
    expect(providerKeyForModel('claude-imaginary-9')).toBe('google');
    expect(providerKeyForModel('gpt-99')).toBe('google');
    expect(providerKeyForModel('')).toBe('google');
    expect(providerKeyForModel(undefined)).toBe('google');
  });
});
