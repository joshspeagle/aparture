// The docs state every model's id, role and price, the model that each step uses
// by default, and what a run costs. These tests compare those tables with the
// code, so a registry update cannot leave them behind.

import { afterEach, describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { chooseModels, REPLY_TOKENS } from '../../lib/daily/askModel.js';
import { GROUP_SIZE } from '../../lib/daily/grade.js';
import { NOTES_TOKENS } from '../../lib/daily/read.js';
import { WRITING_TOKENS } from '../../lib/daily/write.js';
import { PROVIDERS } from '../../lib/llm/providers.js';
import { costOf, STEPS } from '../../docs/.vitepress/theme/figures/cost.js';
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

describe('docs/details/settings.md', () => {
  const page = read('details/settings.md');

  it('lists exactly the registered models under their provider, with role and price', () => {
    const dollars = (n) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);
    const parts = page.slice(page.indexOf('## Models and prices')).split('\n### ').slice(1);
    const listed = parts.flatMap((part) =>
      idRows(part).map(([id, role, price]) => [part.split('\n')[0], id, role.toLowerCase(), price])
    );
    const registered = AVAILABLE_MODELS.map((m) => [
      m.provider,
      code(m.id),
      m.role,
      `${dollars(m.inputPerMTok)} / ${dollars(m.outputPerMTok)}`,
    ]);
    expect(listed.sort()).toEqual(registered.sort());
  });

  const [settings, defaults] = section(page, '## Models for each step', '## Check the keys')
    .split('| Step ')
    .slice(1)
    .map((table) => tableRows(`| Step ${table}`));

  it("names every step's setting as config.json has it", () => {
    const listed = settings.slice(2).map((cells) => cells.at(-1));
    expect(listed).toEqual(Object.keys(defaultsOf('Google')).map(code));
  });

  it('shows the default of every step for every provider', () => {
    const [header, , ...rows] = defaults;
    // The run takes the first provider of this order that has a key.
    expect(header.slice(1)).toEqual(Object.keys(STAGE_MODELS));
    header.slice(1).forEach((provider, i) => {
      const listed = Object.fromEntries(
        rows.map((cells) => [cells[0].toLowerCase(), cells[i + 1]])
      );
      expect(listed, provider).toEqual(defaultsOf(provider));
    });
  });
});

describe('docs/start/keys.md', () => {
  it('plans a run with the group size and the reply allowances of lib/daily', () => {
    const replies = Object.entries(STEPS).map(([step, { tokensOut }]) => [step, tokensOut]);
    expect(Object.fromEntries(replies)).toEqual({
      grading: REPLY_TOKENS,
      ranking: REPLY_TOKENS,
      reading: NOTES_TOKENS,
      writing: WRITING_TOKENS,
      checking: REPLY_TOKENS,
    });
    expect(STEPS.grading.calls).toBe(Math.round(100 / GROUP_SIZE));
  });

  const page = read('start/keys.md');
  const [header, , ...rows] = tableRows(section(page, '## What a run costs', '## Google'));

  it('has the calls and the cost of every step for every provider', () => {
    const dollars = (n) => `$${n.toFixed(2)}`;
    const steps = Object.keys(STEPS);
    expect(rows).toHaveLength(steps.length + 1);
    expect(header.slice(1).sort()).toEqual(Object.keys(STAGE_MODELS).sort());
    header.slice(1).forEach((provider, i) => {
      const cost = costOf(provider);
      for (const step of steps) {
        const cells = rows.find(([name]) => name.toLowerCase().startsWith(step));
        const { calls } = STEPS[step];
        expect(cells[0].endsWith(`, ${calls} call${calls > 1 ? 's' : ''}`), step).toBe(true);
        expect(cells[i + 1], `${provider}, ${step}`).toBe(dollars(cost[step]));
      }
      const total = Object.values(cost).reduce((sum, part) => sum + part);
      expect(rows.at(-1)[i + 1], provider).toBe(`**${dollars(total)}**`);
      // The description of the figure, for a reader who cannot see it.
      expect(page).toMatch(new RegExp(`${total.toFixed(2)}( dollars)? for ${provider}`));
    });
  });
});
