// The docs state every model's id, role and price, and the model that each step
// uses by default. These tests compare those tables with the code, so a registry
// update cannot leave them behind.

import { afterEach, describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { chooseModels } from '../../lib/daily/askModel.js';
import { PROVIDERS } from '../../lib/llm/providers.js';
import { AVAILABLE_MODELS, STAGE_MODELS } from '../../utils/models.js';

const read = (file) => fs.readFileSync(path.resolve(process.cwd(), 'docs', file), 'utf8');
const section = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to));
const code = (id) => `\`${id}\``;

// Rows of every Markdown table in `text`, as arrays of trimmed cells.
const tableRows = (text) =>
  text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .slice(1, line.lastIndexOf('|'))
        .split('|')
        .map((cell) => cell.trim())
    );

// The same rows without headers: the ones whose first cell is an id.
const idRows = (text) => tableRows(text).filter(([first]) => first.startsWith('`'));

/** The model of each step when `provider` is the only one with a key. */
function defaultsOf(provider) {
  for (const { apiKeyEnv } of Object.values(PROVIDERS)) if (apiKeyEnv) vi.stubEnv(apiKeyEnv, '');
  vi.stubEnv(PROVIDERS[provider.toLowerCase()].apiKeyEnv, 'key');
  return Object.fromEntries(Object.entries(chooseModels()).map(([step, id]) => [step, code(id)]));
}

afterEach(() => vi.unstubAllEnvs());

describe('docs/concepts/model-selection.md', () => {
  const page = read('concepts/model-selection.md');

  it('lists exactly the registered models, with their API id, role and price', () => {
    const dollars = (n) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);
    const listed = idRows(section(page, '## Current lineup', '### Models removed')).map(
      ([id, apiId, role, price]) => [id, apiId, role.toLowerCase(), price]
    );
    const registered = AVAILABLE_MODELS.map((m) => [
      code(m.id),
      code(m.apiId),
      m.role,
      `${dollars(m.inputPerMTok)} / ${dollars(m.outputPerMTok)}`,
    ]);
    expect(listed.sort()).toEqual(registered.sort());
  });

  it("names every step's setting as config.json has it", () => {
    const listed = tableRows(section(page, '## The steps', '## Current lineup'))
      .map((cells) => cells.at(-1))
      .filter((cell) => cell.startsWith('`') && cell !== '`config.json`');
    expect(listed).toEqual(Object.keys(defaultsOf('Google')).map(code));
  });

  it('shows the default of every step for every provider', () => {
    const [header, , ...rows] = tableRows(
      section(page, '## Models by step and provider', '## What to consider')
    );
    const providers = header.slice(1);
    // The run takes the first provider of this order that has a key.
    expect(providers).toEqual(Object.keys(STAGE_MODELS));
    providers.forEach((provider, i) => {
      const listed = Object.fromEntries(
        rows.map((cells) => [cells[0].toLowerCase(), cells[i + 1]])
      );
      expect(listed, provider).toEqual(defaultsOf(provider));
    });
  });
});

describe.each([
  ['Anthropic', 'getting-started/api-keys-anthropic.md'],
  ['OpenAI', 'getting-started/api-keys-openai.md'],
  ['Google', 'getting-started/api-keys-google.md'],
  ['xAI', 'getting-started/api-keys-xai.md'],
  ['OpenRouter', 'getting-started/api-keys-openrouter.md'],
])('%s setup page', (provider, file) => {
  const page = read(file);

  it('shows the default of every step, and a model of this provider for the podcast', () => {
    const rows = tableRows(section(page, '. Recommended models', '. Cost estimate'));
    const listed = Object.fromEntries(
      rows.map(([step, model]) => [step.match(/\(`(\w+)`\)/)?.[1], model]).filter(([step]) => step)
    );
    expect(listed).toEqual(defaultsOf(provider));
    const podcast = rows.find(([step]) => step.startsWith('Podcast'));
    expect(podcast[1]).toBe(code(STAGE_MODELS[provider].writing));
  });

  it('prices exactly the registered models', () => {
    const listed = idRows(section(page, '### Per-model pricing', '### Worked calculation')).map(
      (cells) => {
        const prices = cells.filter((c) => c.startsWith('$')).map((c) => Number(c.slice(1)));
        return [cells[0].match(/^`([^`]+)`/)[1], prices[0], prices.at(-1)];
      }
    );
    const registered = AVAILABLE_MODELS.filter((m) => m.provider === provider).map((m) => [
      m.id,
      m.inputPerMTok,
      m.outputPerMTok,
    ]);
    expect(listed.sort()).toEqual(registered.sort());
  });
});
