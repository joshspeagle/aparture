// The docs state every model's id, role and price, and the models each stage
// uses. These tests compare those tables with utils/models.js, so a registry
// update cannot leave them behind.

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { AVAILABLE_MODELS, DEFAULT_STAGE_MODELS, STAGE_MODELS } from '../../utils/models.js';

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

const lineup = (stages) =>
  Object.fromEntries(Object.entries(stages).map(([slot, id]) => [slot, code(id)]));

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

  it('shows the lineup of every provider', () => {
    const text = section(page, '### Models by stage', '## Example configurations');
    const providers = tableRows(text)[0].slice(1);
    expect([...providers].sort()).toEqual(Object.keys(STAGE_MODELS).sort());
    providers.forEach((provider, i) => {
      const listed = Object.fromEntries(
        idRows(text).map((cells) => [cells[0].slice(1, -1), cells[i + 1]])
      );
      expect(listed, provider).toEqual(lineup(STAGE_MODELS[provider]));
    });
  });
});

describe('default models in the docs', () => {
  it.each([
    ['concepts/model-selection.md', '## The model slots', '## Current lineup'],
    ['using/tuning-the-pipeline.md', '## Per-stage model slots', '### Spend on'],
  ])('%s shows the default of every slot', (file, from, to) => {
    const listed = Object.fromEntries(
      idRows(section(read(file), from, to)).map((cells) => [cells[0].slice(1, -1), cells[2]])
    );
    expect(listed).toEqual(lineup(DEFAULT_STAGE_MODELS));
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

  it('recommends the lineup in STAGE_MODELS', () => {
    const listed = Object.fromEntries(
      tableRows(section(page, '. Recommended models', '. Cost estimate'))
        .map(([stage, model]) => [stage.match(/\(`(\w+)`\)/)?.[1], model])
        .filter(([slot]) => slot)
    );
    expect(listed).toEqual(lineup(STAGE_MODELS[provider]));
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
