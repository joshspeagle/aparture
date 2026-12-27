// The docs state every model's id, role and price, the model that each step uses
// by default, what each step needs, and what a run costs. These tests compare those tables with the
// code, so a registry update cannot leave them behind.

import { afterEach, describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { chooseModels, REPLY_TOKENS } from '../../lib/daily/askModel.js';
import { GROUP_SIZE } from '../../lib/daily/grade.js';
import { NOTES_TOKENS } from '../../lib/daily/read.js';
import { WRITING_TOKENS, writingCalls } from '../../lib/daily/write.js';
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

// Whether a table's cell, such as "**Grading**" or "Grading and checking", names the step.
const namesStep = (cell, step) => cell.toLowerCase().includes(step);

/** The model of each step when `provider` is the only one with a key. */
function defaultsOf(provider) {
  for (const { apiKeyEnv } of Object.values(PROVIDERS)) if (apiKeyEnv) vi.stubEnv(apiKeyEnv, '');
  vi.stubEnv(PROVIDERS[provider.toLowerCase()].apiKeyEnv, 'key');
  return Object.fromEntries(Object.entries(chooseModels()).map(([step, id]) => [step, code(id)]));
}

afterEach(() => vi.unstubAllEnvs());

describe('docs/reference/models.md', () => {
  const page = read('reference/models.md');
  const steps = Object.keys(STEPS);

  it('lists exactly the registered models with provider, role and price', () => {
    const dollars = (n) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);
    const [, , ...rows] = tableRows(page.slice(page.indexOf('## Models and prices')));
    const listed = rows.map(([provider, id, role, price]) => [
      provider,
      id,
      role.toLowerCase(),
      price,
    ]);
    const registered = AVAILABLE_MODELS.map((m) => [
      m.provider,
      code(m.id),
      m.role,
      `${dollars(m.inputPerMTok)} / ${dollars(m.outputPerMTok)}`,
    ]);
    expect(listed.sort()).toEqual(registered.sort());
  });

  const defaults = section(page, '## The defaults', '## Models and prices');

  it('shows the default of every step for every provider', () => {
    const [header, , ...rows] = tableRows(defaults);
    expect(rows.map(([provider]) => provider).sort()).toEqual(Object.keys(STAGE_MODELS).sort());
    for (const [provider, ...models] of rows) {
      const listed = Object.fromEntries(
        steps.map((step) => [step, models[header.slice(1).findIndex((h) => namesStep(h, step))]])
      );
      expect(listed, provider).toEqual(defaultsOf(provider));
    }
  });

  it('gives the order in which a run looks for a key, and the names in config.json', () => {
    const order = Object.keys(STAGE_MODELS);
    expect(defaults).toContain(`${order.slice(0, -1).join(', ')}, and ${order.at(-1)}`);
    for (const step of Object.keys(defaultsOf('Google'))) expect(defaults).toContain(code(step));
  });

  it('gives the tokens that a call of each step can need', () => {
    const [, , ...rows] = tableRows(section(page, '## What each step needs', '## How to choose'));
    // The notes on three earlier papers for each of 12 full reads (lib/daily/brief.js).
    const earlier = (12 * 3 * 6_000) / 4;
    const longest = (step, notes) =>
      Math.max(
        ...writingCalls(12, notes, { writing: 'writing', checking: 'checking' })
          .filter(({ model }) => model === step)
          .map(({ tokensIn, replyTokens = REPLY_TOKENS }) => tokensIn + replyTokens)
      );
    const one = ({ tokensIn, tokensOut }) => tokensIn + tokensOut;
    const needs = {
      grading: [one(STEPS.grading)],
      ranking: [one(STEPS.ranking)],
      reading: [one(STEPS.reading), 300_000 / 4 + 2_000 + NOTES_TOKENS],
      writing: [longest('writing', 0), longest('writing', earlier)],
      checking: [longest('checking', 0), longest('checking', earlier)],
    };
    expect(rows).toHaveLength(steps.length);
    for (const step of steps) {
      const cells = rows.find(([name]) => namesStep(name, step));
      expect(Number(cells.at(-2).split(' ')[0]), step).toBe(STEPS[step].calls);
      const listed = cells
        .at(-1)
        .split(' to ')
        .map((n) => Number(n.replace(',', '')));
      expect(listed, step).toEqual(needs[step].map((n) => Math.round(n / 1000) * 1000));
    }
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
  const [header, , ...rows] = tableRows(
    section(page, '## What a run costs', '## What to know about each provider')
  );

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
