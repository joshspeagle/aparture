import fs from 'node:fs';
// What code settles, refuses and repairs in a briefing. The checks of quotes and
// numbers themselves are compared with the skill's in tests/skill/test_app_checks.py.
import { describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import {
  BRIEFING_SCHEMA,
  createChecker,
  fitSchema,
  placeOf,
  settleProblems,
  explained,
  tidyBriefing,
  withChanges,
} from '../../../lib/daily/briefing.js';
import { buildPage, fillTemplate } from '../../../lib/daily/page.js';
import { buildSavedPage } from '../../../lib/daily/savedPage.js';
import { openWriter, RULES } from '../../../lib/daily/write.js';

const SENTENCE = 'We measure a value of 72.7 for the 78 galaxies in our whole sample.';
const [A, B, C, D] = [1, 2, 3, 4].map((n) => `2612.0000${n}`);
const OLD = '2611.00009';
const SEEN = '2610.00008'; // The reader has seen it, and no notes on it were found.

const material = {
  papers: new Map(
    [A, B, C, D].map((id) => [
      id,
      { id, title: `Title of ${id}`, authors: ['A. Author'], abstract: 'It has 55 parts.' },
    ])
  ),
  notes: new Map(
    [A, B].map((id) => [id, { read: 'full', minutes: 20, text: `It finds 72.7.\n\n> ${SENTENCE}` }])
  ),
  texts: new Map(
    [A, B].map((id) => [
      id,
      {
        text: `Intro. ${SENTENCE} End.`,
        html: true,
        figures: [{ id: 'S1.F1', caption: 'Figure 1: x', src: `${id}v1/x1.png` }],
      },
    ])
  ),
  earlier: new Map([[OLD, 'An older paper with 31 stars.']]),
  remembered: [OLD, SEEN],
};

const paper = (id, more) => ({
  id,
  short: 'Short',
  pitch: 'Pitch.',
  text: 'Text.',
  more: 'More.',
  for_reader: '',
  because: '',
  figure: { id: '', caption: '' },
  ...more,
});
const reply = (papers, more) => ({
  headline: 'Headline',
  lede: 'Opening.',
  themes: [{ title: 'Theme', intro: 'Intro.', papers }],
  also: [],
  missed: [],
  ...more,
});
const tidy = (...args) => tidyBriefing(reply(...args), material);
const first = (briefing) => briefing.themes[0].papers[0];

describe('tidyBriefing', () => {
  it('keeps the marks that open a paragraph with words in it', () => {
    const [entry] = explained(
      tidy([
        paper(A, {
          pitch: '[!opinion] A pitch.',
          text: 'One.\n\n[!note] Two. [!opinion] Three.\n\n[!opinion]\n\nFour.',
        }),
      ])
    );
    expect(entry.pitch).toBe('A pitch.');
    expect(entry.text.split(/\n\s*\n/)).toEqual(['One.', '[!note] Two. Three.', 'Four.']);
  });

  it('drops unknown and repeated papers, and moves an unread one out of the themes', () => {
    const briefing = tidy(
      [paper(A), paper('2699.99999'), paper(A), paper(C, { pitch: 'Known.' })],
      {
        also: [
          { id: A, line: 'Again.' },
          { id: D, line: 'New.' },
        ],
      }
    );
    expect(briefing.themes[0].papers.map(({ id }) => id)).toEqual([A]);
    expect(briefing.also).toEqual([
      { id: C, line: 'Known.' },
      { id: D, line: 'New.' },
    ]);
  });

  it.each([
    ['See [[S1.F1]] here.', 'See \n\n[[S1.F1]]\n\n here.', 'More.'],
    ['Text.', 'Text.\n\n[[S1.F1]]', 'More.'],
    ['Text.\n\n[[S9.F9]]', 'Text.\n\n[[S1.F1]]', 'More.'],
  ])('gives the figure one paragraph of its own in %j', (text, wanted, more) => {
    const figure = { id: 'S1.F1', caption: 'c' };
    expect(first(tidy([paper(A, { text, figure })]))).toMatchObject({ text: wanted, more, figure });
  });

  it('leaves out a figure that the paper does not have', () => {
    const figure = { id: 'S9.F9', caption: 'c' };
    const settled = first(tidy([paper(A, { text: 'Text.\n\n[[S9.F9]]', figure })]));
    expect(settled).toMatchObject({ text: 'Text.', figure: null });
  });

  it('repairs TeX whose backslash was read as part of a control character', () => {
    const text = 'So $3 \times 4$, $\frac{1}{2}$, $\beta$ and $\rho$.';
    expect(first(tidy([paper(A, { text })])).text).toBe(
      'So $3 \\times 4$, $\\frac{1}{2}$, $\\beta$ and $\\rho$.'
    );
  });

  it('repairs the commands that begin with n in inline mathematics alone', () => {
    const text = 'So $\nu$ and $x \neq 3 \notin S$.\nup to\n\n$$\nu = 1$$ for $5.\n\nu $5';
    expect(first(tidy([paper(A, { text })])).text).toBe(
      'So $\\nu$ and $x \\neq 3 \\notin S$.\nup to\n\n$$\nu = 1$$ for $5.\n\nu $5'
    );
  });

  it('leaves double brackets in mathematics alone', () => {
    const text = 'So $[[x]]$ and $$[[y]]$$ but [[z]].';
    expect(first(tidy([paper(A, { text })])).text).toBe('So $[[x]]$ and $$[[y]]$$ but .');
  });

  it('takes ids with a prefix, a version or an address', () => {
    const briefing = tidy([paper(`arXiv:${A}`), paper(`${B}v2`)], {
      also: [{ id: `https://arxiv.org/abs/${C}`, line: 'New.' }],
    });
    expect(briefing.themes[0].papers.map(({ id }) => id)).toEqual([A, B]);
    expect(briefing.also).toEqual([{ id: C, line: 'New.' }]);
  });

  it('lists the earlier papers that an entry names', () => {
    expect(first(tidy([paper(A, { text: `See [it](${OLD}).` })])).earlier).toEqual([OLD]);
  });
});

describe('createChecker', () => {
  const check = createChecker(material);
  const problems = (...args) => check(tidy(...args)).map(({ where, field }) => `${where} ${field}`);

  it('accepts numbers of the notes, the paper, its abstract and a named earlier paper', () => {
    expect(problems([paper(A), paper(B)], { lede: 'Of 4 papers, 2 were read.' })).toEqual([]);
    const text = `It is 72.7, or about 73, for 78 galaxies with 55 parts, and 31 in [it](${OLD}).`;
    expect(problems([paper(A, { text }), paper(B)], { lede: 'Of 78, 55 and 31.' })).toEqual([]);
  });

  it.each([
    ['a number without a source', { text: 'It is 47.' }, 'text'],
    ['a number of an earlier paper that is not named', { text: 'It is 31.' }, 'text'],
    ['a number beside an id', { more: `See [it](${SEEN}) for 47 more.` }, 'more'],
    ['an id that nothing names', { more: 'See [it](2612.99999).' }, 'more'],
    ['an invented quote', { text: `Text.\n\n> ${SENTENCE.replace('whole', 'other')}` }, 'text'],
    ['a short quote', { text: 'Text.\n\n> We measure a value' }, 'text'],
    ['an empty field', { short: ' ' }, 'short'],
  ])('refuses %s', (_name, change, field) => {
    expect(problems([paper(A, change)])).toEqual([`${A} ${field}`]);
  });

  it('accepts the id of any paper that the reader has seen, also in plain text', () => {
    const text = `See [it](${SEEN}) and arXiv:${SEEN}v2.`;
    expect(problems([paper(A, { text }), paper(B)])).toEqual([]);
  });

  it('looks at every other part of the page', () => {
    const found = problems([paper(A)], {
      headline: 'A bias of 47%',
      lede: `> ${SENTENCE}`,
      also: [{ id: C, line: 'It has 47.' }],
      missed: [{ id: D, reason: 'It has 47.' }],
    });
    expect(found).toEqual(['opening headline', 'opening lede', `${C} line`, `${D} reason`]);
  });

  it('takes out an invented quote and names the numbers that are left', () => {
    const invented = '> The authors never wrote this sentence anywhere in the paper.';
    const text = `It is 47.\n\n${invented}\n\n> ${SENTENCE}`;
    const briefing = tidy([paper(A, { text })]);
    const settled = settleProblems(briefing, check(briefing), material);
    expect(first(settled.briefing).text).toBe(`It is 47.\n\n> ${SENTENCE}`);
    expect(settled.gaps).toEqual([
      `A check of [${A}](${A}) failed: numbers that are not in its sources: 47.`,
    ]);
  });
});

it('names a text that held only an invented quote', () => {
  const text = '> The authors never wrote this sentence anywhere in the paper.';
  const briefing = tidy([paper(A, { text })]);
  const settled = settleProblems(briefing, createChecker(material)(briefing), material);
  expect(first(settled.briefing).text).toBe('');
  expect(settled.gaps).toEqual([
    `A check of [${A}](${A}) failed: one of its texts held only an invented quote.`,
  ]);
});

it.each([
  ['Opening', 'opening'],
  ['theme 1: Theme', 'theme 1'],
  ['THEME 1', 'theme 1'],
  ['Theme', 'theme 1'],
  [`arXiv:${A}v1`, A],
  [`[Short](${A})`, A],
])('reads the place %j as %j', (said, place) => {
  expect(placeOf(said, tidy([paper(A)]))).toBe(place);
});

describe('fitSchema', () => {
  it('gives a reply the form of its schema', () => {
    const broken = { headline: null, lede: 5, themes: [null, 'x', { papers: { id: A } }] };
    expect(fitSchema(BRIEFING_SCHEMA, broken)).toEqual({
      headline: '',
      lede: '5',
      themes: [{ title: '', intro: '', papers: [] }],
      also: [],
      missed: [],
    });
  });
});

describe('withChanges', () => {
  it('replaces the named fields, and keeps the figure in its place', () => {
    const figure = { id: 'S1.F1', caption: 'c' };
    const briefing = tidy([paper(A, { text: 'Text.\n\n[[S1.F1]]', figure })]);
    const changed = withChanges(
      briefing,
      [
        { where: A, field: 'text', value: 'New text.' },
        { where: A, field: 'caption', value: 'New caption.' },
        { where: 'Theme 1', field: 'title', value: 'New title' },
        { where: 'opening', field: 'headline', value: 'New headline' },
        { where: A, field: 'id', value: B },
        { where: 'theme 7', field: 'title', value: 'None' },
      ],
      material
    );
    expect(changed.headline).toBe('New headline');
    expect(changed.themes[0].title).toBe('New title');
    expect(first(changed)).toMatchObject({
      id: A,
      text: 'New text.\n\n[[S1.F1]]',
      figure: { id: 'S1.F1', caption: 'New caption.' },
    });
  });
});

it('gives the writer every section of the rules from the page to the style', () => {
  const rules = fs.readFileSync('.claude/skills/aparture/rules/writing.md', 'utf8');
  const all = [...rules.matchAll(/^## (.+)$/gm)].map(([, heading]) => heading);
  expect(RULES).toEqual(all.slice(0, all.indexOf('The file')));
});

describe('openWriter', () => {
  const grade = { fit: 8, strength: 6, reason: 'Core topic' };
  const input = {
    read: [A, B].map((id) => material.papers.get(id)),
    others: [material.papers.get(C)],
    grades: new Map([A, B, C, D].map((id) => [id, grade])),
    related: new Map([
      [A, [{ id: OLD, line: `${OLD} (2026-12-01, in a briefing) An older paper` }]],
      [B, []],
    ]),
    material,
  };
  const open = (ask) =>
    openWriter({
      ask,
      models: { writing: 'writer', checking: 'checker' },
      reader: 'My profile',
      input,
      log: () => {},
    });
  const answers = (replies) =>
    vi.fn(async ({ name }) => {
      const reply = replies[name];
      // The first of several replies answers the first call, and the last one every later call.
      const next = !reply?.inTurn
        ? reply
        : reply.inTurn[reply.inTurn.length > 1 ? 'shift' : 'at'](0);
      if (next instanceof Error) throw next;
      return next;
    });
  const asked = (ask, name) =>
    ask.mock.calls.map(([request]) => request).filter((r) => r.name === name);

  it('gives the writer the notes, the earlier papers and the next ones', async () => {
    const ask = answers({ briefing: reply([paper(A)]) });
    const briefing = await (await open(ask)).write();
    const [{ prompt, model }] = asked(ask, 'briefing');
    expect(model).toBe('writer');
    expect(prompt).toContain('My profile');
    expect(prompt).toContain('- S1.F1: Figure 1: x');
    expect(prompt).toContain(`Notes on ${OLD}:\n\nAn older paper with 31 stars.`);
    expect(prompt).toContain('## How to explain');
    expect(prompt).not.toContain('briefing.json');
    // A paper that was read and forgotten is still on the page.
    expect(briefing.missed).toEqual([{ id: B, reason: 'Core topic' }]);
  });

  const [nothing, noFacts, noReader] = [
    { changes: [] },
    { problems: [] },
    { papers: [{ id: A, problem: 'p', idea: 'i', result: 'r', limit: 'l', lost: [] }] },
  ];
  /** The review of a briefing and its corrections, with these replies. */
  async function finish(briefing, replies) {
    const ask = answers({
      fact_check: noFacts,
      cold_read: noReader,
      changes: nothing,
      ...replies,
    });
    const writer = await open(ask);
    const found = await writer.review(briefing);
    return { ask, ...(await writer.correct(briefing, found)) };
  }
  const fault = { where: A, field: 'pitch', quote: 'Pitch.', what: 'Too strong.' };
  const once = (problem) => ({ inTurn: [{ problems: [problem] }, noFacts] });

  it('has the problems of both checks corrected, and stops when none is left', async () => {
    const { ask, briefing, gaps } = await finish(tidy([paper(A)]), {
      fact_check: once(fault),
      cold_read: {
        papers: [
          { id: `${A}v1`, problem: 'p', idea: 'i', result: 'r', lost: ['"Text." (why)', null] },
        ],
      },
      changes: { changes: [{ where: `arXiv:${A}`, field: 'pitch', value: 'Weaker.' }] },
    });
    const [fix, ...more] = asked(ask, 'changes');
    expect(more).toEqual([]);
    expect(fix.prompt).toContain(
      `- ${A}, \`pitch\`: "Pitch." differs from its source. Too strong.`
    );
    expect(fix.prompt).toContain('could not say its limit');
    expect(fix.prompt).toContain('was lost at "Text." (why)');
    expect(first(briefing).pitch).toBe('Weaker.');
    expect(gaps).toEqual([]);
    expect(asked(ask, 'cold_read')[0].prompt).not.toContain(SENTENCE);
  });

  it.each([
    ['nothing was changed', []],
    ['the words stand', [{ where: A, field: 'pitch', value: 'Indeed. Pitch.' }]],
  ])('names a fault that the fact check found when %s', async (_name, changes) => {
    const { ask, gaps } = await finish(tidy([paper(A)]), {
      fact_check: { problems: [fault] },
      changes: { changes },
    });
    expect(asked(ask, 'changes')).toHaveLength(2);
    expect(gaps).toEqual([
      `A check of [${A}](${A}) failed: "Pitch." differs from its source. Too strong.`,
    ]);
  });

  it('finds the words of a fault in another field than the named one', async () => {
    const { ask, gaps } = await finish(tidy([paper(A)]), {
      fact_check: once({ ...fault, field: 'text' }),
      changes: { changes: [{ where: A, field: 'pitch', value: 'Weaker.' }] },
    });
    expect(asked(ask, 'changes')).toHaveLength(1);
    expect(gaps).toEqual([]);
  });

  it('compares each correction with its sources, and has a new error corrected too', async () => {
    const wrong = { ...fault, quote: 'Weaker.', what: 'The source says stronger.' };
    const change = (value) => ({ changes: [{ where: A, field: 'pitch', value }] });
    const { ask, briefing, gaps } = await finish(tidy([paper(A), paper(B)]), {
      cold_read: { papers: [A, B].map((id) => ({ ...noReader.papers[0], id })) },
      fact_check: { inTurn: [{ problems: [fault] }, { problems: [wrong] }, noFacts] },
      changes: { inTurn: [change('Weaker.'), change('Right.')] },
    });
    expect(first(briefing).pitch).toBe('Right.');
    expect(gaps).toEqual([]);
    const [whole, again] = asked(ask, 'fact_check').map(({ prompt }) => prompt);
    expect(whole).toContain(`<paper id="${B}">`);
    expect(whole).toContain('a dropped qualifier');
    // The short check has the changed text and the sources of its paper alone.
    expect(again).toContain('"pitch": "Weaker."');
    expect(again).not.toContain('"text"');
    expect(again).not.toContain(`<paper id="${B}">`);
    expect(asked(ask, 'fact_check')).toHaveLength(3);
  });

  it('names an error that the last correction made, and a check of it that failed', async () => {
    const [cut, wrong] = [
      Object.assign(new Error('cut'), { code: 'OUTPUT_TRUNCATED' }),
      { ...fault, quote: 'Weaker.', what: 'No.' },
    ];
    const change = (value) => ({ changes: [{ where: A, field: 'pitch', value }] });
    const { gaps } = await finish(tidy([paper(A)]), {
      fact_check: { inTurn: [{ problems: [fault] }, cut, { problems: [wrong] }] },
      changes: { inTurn: [change('Pitch. Still.'), change('Weaker.')] },
    });
    expect(gaps).toEqual([
      'No model compared the corrections of this briefing with its sources.',
      `A check of [${A}](${A}) failed: "Weaker." differs from its source. No.`,
    ]);
  });

  it('shares the papers of a long briefing among several fact checks', async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `2612.0100${i}`);
    const record = (id) => ({ ...material.papers.get(A), id });
    const long = {
      ...material,
      papers: new Map(ids.map((id) => [id, record(id)])),
      notes: new Map(ids.map((id) => [id, material.notes.get(A)])),
      texts: new Map(ids.map((id) => [id, material.texts.get(A)])),
    };
    const ask = answers({ fact_check: noFacts, cold_read: { papers: [{ id: ids[0] }] } });
    const writer = await openWriter({
      ask,
      models: { writing: 'writer', checking: 'checker' },
      reader: 'My profile',
      input: {
        read: [...long.papers.values()],
        others: [],
        grades: new Map(ids.map((id) => [id, grade])),
        related: new Map(ids.map((id) => [id, []])),
        material: long,
      },
      log: () => {},
    });
    const briefing = tidyBriefing(
      reply(
        ids.map((id) => paper(id)),
        { lede: `Read [this one](${ids[0]}).` }
      ),
      long
    );
    await writer.review(briefing);
    // The calls run side by side, so either can be the first to reach the model.
    const isFirst = (prompt) => prompt.includes('"where": "theme 1"');
    const prompts = asked(ask, 'fact_check')
      .map(({ prompt }) => prompt)
      .sort((a, b) => isFirst(b) - isFirst(a));
    const sources = prompts.map((prompt) =>
      [...prompt.matchAll(/<paper id="([^"]+)">/g)].map(([, id]) => id)
    );
    // The theme's introduction goes with its first papers and needs the sources of all.
    expect(sources).toEqual([ids, [ids[0], ...ids.slice(5)]]);
    for (const prompt of prompts) expect(prompt).toContain('"where": "opening"');
    expect(prompts[1]).not.toContain('"where": "theme 1"');
    expect(prompts[1]).not.toContain(`"where": "${ids[0]}"`);

    // What one of the checks found stays when the other one fails.
    const cut = Object.assign(new Error('cut'), { code: 'OUTPUT_TRUNCATED' });
    const fact = { where: ids[0], field: 'pitch', quote: 'Pitch.', what: 'No.' };
    const replies = [{ problems: [fact] }, cut];
    ask.mockImplementation(async ({ name }) => {
      const next = name === 'fact_check' ? replies.shift() : { papers: [{ id: ids[0] }] };
      if (next instanceof Error) throw next;
      return next;
    });
    const found = await writer.review(briefing);
    expect(found.facts).toMatchObject([{ where: ids[0], words: 'Pitch.' }]);
    expect(found.gaps).toEqual(['No model compared a part of this briefing with its sources.']);
  });

  it('gives a check the sources of every paper that a text names', async () => {
    const texts = { text: `It contradicts [the other](${B}).` };
    const change = { changes: [{ where: A, field: 'text', value: `It confirms [it](${B}).` }] };
    const { ask } = await finish(tidy([paper(A, texts), paper(B)]), {
      cold_read: { papers: [A, B].map((id) => ({ ...noReader.papers[0], id })) },
      fact_check: once({ ...fault, field: 'text', quote: 'It contradicts' }),
      changes: change,
    });
    const again = asked(ask, 'fact_check')[1].prompt;
    for (const id of [A, B]) expect(again).toContain(`<paper id="${id}">`);

    // An opening can be about papers that are known from their abstracts alone.
    const quiet = tidy([paper(A)], { also: [{ id: C, line: 'Known.' }], lede: 'Pitch. All.' });
    const { ask: next } = await finish(quiet, {
      fact_check: once({ ...fault, where: 'opening', field: 'lede' }),
      changes: { changes: [{ where: 'opening', field: 'lede', value: 'Better.' }] },
    });
    expect(asked(next, 'fact_check')[1].prompt).toContain(`<paper id="${C}">`);
  });

  it('goes on after a stop without paying for a correction or its check again', async () => {
    const stopped = Object.assign(new Error('no credit'), { code: 'QUOTA' });
    const replies = {
      cold_read: noReader,
      fact_check: { inTurn: [{ problems: [fault] }, stopped] },
      changes: { changes: [{ where: A, field: 'pitch', value: 'Weaker.' }] },
    };
    const briefing = tidy([paper(A)]);
    const writer = await open(answers(replies));
    const found = await writer.review(briefing);
    let saved;
    const keep = async (state) => (saved = JSON.stringify(state));
    await expect(writer.correct(briefing, found, { keep })).rejects.toThrow('no credit');

    const ask = answers({ ...replies, fact_check: noFacts });
    const done = await (
      await open(ask)
    ).correct(briefing, found, { keep, state: JSON.parse(saved) });
    expect(first(done.briefing).pitch).toBe('Weaker.');
    expect(asked(ask, 'changes')).toHaveLength(0);
    expect(asked(ask, 'fact_check')).toHaveLength(1);
    expect(done.gaps).toEqual([]);

    const last = answers(replies);
    await (await open(last)).correct(briefing, found, { keep, state: JSON.parse(saved) });
    expect(last).not.toHaveBeenCalled();
  });

  it('names a fault once when each check finds it in other words', async () => {
    const { gaps } = await finish(tidy([paper(A)]), {
      fact_check: {
        inTurn: ['One.', 'Two.', 'Three.'].map((what) => ({ problems: [{ ...fault, what }] })),
      },
      changes: {
        inTurn: ['Pitch. A', 'Pitch. B'].map((value) => ({
          changes: [{ where: A, field: 'pitch', value }],
        })),
      },
    });
    expect(gaps).toEqual([
      `A check of [${A}](${A}) failed: "Pitch." differs from its source. One.`,
    ]);
  });

  it('has a page that is too long shortened, and leaves a length out of the gaps', async () => {
    const words = (count) => Array(count).fill('word').join(' ');
    const long = tidy([paper(A, { text: words(3_600) }), paper(B, { text: words(290) })]);
    const { ask, gaps } = await finish(long, {
      cold_read: { papers: [A, B].map((id) => ({ ...noReader.papers[0], id })) },
      changes: { changes: [{ where: A, field: 'text', value: words(500) }] },
    });
    const fixes = asked(ask, 'changes').map(({ prompt }) => prompt);
    expect(fixes).toHaveLength(1);
    expect(fixes[0]).toContain(`- ${A}, \`text\`: it has 3600 words, and the limit is 400`);
    expect(fixes[0]).toContain(`- ${B}, \`text\`: it has 290 words, and the limit is 260`);
    expect(fixes[0]).toMatch(/- the whole page: it is \d+ words too long/);
    expect(gaps).toEqual([]);
  });

  it('takes a judgment that is marked as an opinion as corrected', async () => {
    const more = 'It wins. The baseline is weak. Do not trust it.';
    const { ask, gaps } = await finish(tidy([paper(A, { more })]), {
      fact_check: once({ ...fault, field: 'more', quote: 'Do not trust it.' }),
      changes: {
        changes: [
          {
            where: A,
            field: 'more',
            value: 'It wins.\n\n[!opinion] The baseline is weak. Do not trust it.',
          },
          { where: A, field: 'pitch', value: '[!opinion] A pitch.' },
        ],
      },
    });
    expect(asked(ask, 'changes')).toHaveLength(1);
    expect(gaps).toEqual([]);
  });

  it('takes a sentence with a new qualifier as corrected', async () => {
    const claim = 'First. The method, at 0.5 of the cost, beats every baseline.';
    const { ask, gaps } = await finish(tidy([paper(A, { more: claim.replace('0.5', 'half') })]), {
      fact_check: once({ ...fault, field: 'more', quote: 'beats every baseline' }),
      changes: {
        changes: [
          {
            where: A,
            field: 'more',
            value: 'The method, at half of the cost, beats every baseline on two sets.',
          },
        ],
      },
    });
    expect(asked(ask, 'changes')).toHaveLength(1);
    expect(gaps).toEqual([]);
  });

  it.each([
    ['at its end', 'A sampler wins', 'A sampler wins in two of three cases'],
    [
      'at its start',
      'It wins at 72.7 of the cost.',
      'In one of two samples, It wins at 72.7 of the cost.',
    ],
  ])('takes a qualifier that was added %s as a correction', async (_name, quote, value) => {
    const { ask, gaps } = await finish(tidy([paper(A, { pitch: quote })]), {
      fact_check: once({ ...fault, quote: quote.replace('It wins at 72.7 ', '') }),
      changes: { changes: [{ where: A, field: 'pitch', value }] },
    });
    expect(asked(ask, 'changes')).toHaveLength(1);
    expect(gaps.filter((gap) => gap.includes('differs from its source'))).toEqual([]);
  });

  it('does not name an invented quote that it took out', async () => {
    const quote = 'The authors never wrote this sentence anywhere in the paper.';
    const { briefing, gaps } = await finish(tidy([paper(A, { text: `Text.\n\n> ${quote}` })]), {
      fact_check: { problems: [{ ...fault, field: 'text', quote }] },
    });
    expect(first(briefing).text).toBe('Text.');
    expect(gaps).toEqual([]);
  });

  it('names the entries that a new reader could not follow when they stay as they are', async () => {
    const { gaps } = await finish(tidy([paper(A)]), {
      cold_read: { papers: [{ ...noReader.papers[0], limit: '' }] },
    });
    expect(gaps).toEqual([
      `A new reader could not follow all of [${A}](${A}), and the text was not changed.`,
    ]);
  });

  it.each([[[]], [[{ id: '1' }]]])('counts a second reading of %j as none', async (papers) => {
    const { gaps } = await finish(tidy([paper(A)]), { cold_read: { papers } });
    expect(gaps).toEqual(['No model read this briefing as a new reader.']);
  });

  it.each([
    ['it is no briefing', null],
    ['it explains no paper that was read', reply([paper('2699.99999')])],
  ])('asks for the briefing once more when %s', async (_name, bad) => {
    const replies = [bad, reply([paper(A)])];
    const ask = vi.fn(async () => replies.shift());
    expect(first(await (await open(ask)).write()).id).toBe(A);
    const never = vi.fn(async () => bad);
    await expect((await open(never)).write()).rejects.toThrow('writer');
    expect(never).toHaveBeenCalledTimes(2);
  });

  it('keeps the briefing when a check or a correction fails, and says so', async () => {
    const tooLong = Object.assign(new Error('cut'), { code: 'OUTPUT_TRUNCATED' });
    const noMoney = Object.assign(new Error('limit'), { code: 'OVER_LIMIT' });
    for (const fact_check of [tooLong, null, {}, { problems: 'none' }]) {
      const { briefing, gaps } = await finish(tidy([paper(A, { more: 'It is 47.' })]), {
        fact_check,
        cold_read: noMoney,
        changes: null,
      });
      expect(first(briefing).text).toBe('Text.');
      expect(gaps).toHaveLength(3);
    }
    const broken = { fact_check: new Error('no connection') };
    await expect(finish(tidy([paper(A)]), broken)).rejects.toThrow('no connection');
  });

  it('never accepts an empty value for a field that the page needs', async () => {
    const { ask, briefing } = await finish(tidy([paper(A, { text: 'It is 47.' })]), {
      changes: { changes: [{ where: A, field: 'text', value: ' ' }] },
    });
    expect(first(briefing).text).toBe('It is 47.');
    expect(asked(ask, 'changes')).toHaveLength(2);
  });
});

describe('the page', () => {
  const PNG = Buffer.from('\x89PNG\r\n', 'latin1');
  const build = async (license, image) => {
    const get = vi.fn(async () => image);
    const papers = new Map(material.papers);
    papers.set(A, { ...papers.get(A), license });
    const figure = { id: 'S1.F1', caption: 'c' };
    const html = await buildPage(tidy([paper(A, { figure })], { headline: '</script><b>' }), {
      run: '2026-12-24',
      day: { from: '2026-12-24', through: '2026-12-24', categories: ['stat.ME'] },
      grades: new Map([[A, { fit: 8, strength: 6, reason: 'Core topic' }]]),
      material: { ...material, papers },
      get,
      log: () => {},
    });
    const json = html.split('/* APARTURE-DATA-START */')[1].split('/* APARTURE-DATA-END */')[0];
    return { html, get, data: JSON.parse(json) };
  };

  it('copies a figure only when its license allows that', async () => {
    const closed = await build('http://arxiv.org/licenses/nonexclusive-distrib/1.0/', PNG);
    expect(closed.get).not.toHaveBeenCalled();
    expect(first(closed.data).figure).toEqual({
      id: 'S1.F1',
      caption: 'c',
      label: 'Figure 1',
      href: `https://arxiv.org/html/${A}#S1.F1`,
    });
    const open = await build('http://creativecommons.org/licenses/by/4.0/', PNG);
    expect(open.get).toHaveBeenCalledWith(`https://arxiv.org/html/${A}v1/x1.png`);
    expect(first(open.data).figure.data).toMatch(/^data:image\/png;base64,/);
    const drawn = Buffer.from('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>');
    const svg = await build('http://creativecommons.org/licenses/by/4.0/', drawn);
    expect(first(svg.data).figure.data).toMatch(/^data:image\/svg\+xml;base64,/);
    const many = Buffer.from(`${'<!--a-->'.repeat(600)}<g/>`); // At once.
    const none = await build('http://creativecommons.org/licenses/by/4.0/', many);
    expect(first(none.data).figure.data).toBeUndefined();
    const page = Buffer.from('<!DOCTYPE html><html><svg></svg></html>');
    const other = await build('http://creativecommons.org/licenses/by/4.0/', page);
    expect(first(other.data).figure.data).toBeUndefined();
  });

  it('holds every screened paper, and text cannot end its data', async () => {
    const { html, data } = await build(null, null);
    expect(html).not.toContain('</script><b>');
    expect(data.headline).toBe('</script><b>');
    expect(data.counts).toEqual({ screened: 4, read: 2 });
    expect(data.all[0]).toEqual([A, `Title of ${A}`, 8, 6, 'Core topic', '']);
    expect(data.all[1]).toEqual([B, `Title of ${B}`, null, null, 'No grade.', '']);
  });

  it.each([
    [{ date: '2026-12-23', papers: 241 }, '241 of the screened papers were announced by'],
    [{ date: '2026-12-23', papers: 1 }, '1 of the screened papers was announced by'],
    [undefined, null],
  ])('says how many papers came to a covered announcement: %j', async (addedLater, words) => {
    const day = { from: '2026-12-24', through: '2026-12-24', categories: ['stat.ME'], addedLater };
    const grades = new Map([[A, { fit: 8, strength: 6, reason: 'Core topic' }]]);
    const run = '2026-12-24';
    const html = await buildPage(tidy([paper(A)]), { run, day, grades, material, log: () => {} });
    const saved = await buildSavedPage({
      run: { run, categories: ['stat.ME'], addedLater },
      papers: new Map(),
      briefing: { headline: 'H', lede: 'L', themes: [], also: [], missed: [] },
      readings: new Map(),
    });
    for (const page of [html, saved]) {
      const { window } = new JSDOM(page, {
        runScripts: 'dangerously',
        url: 'https://example.test/',
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      const status = window.document.querySelector('.status').textContent;
      if (words) expect(status).toContain(words);
      else expect(status).toBe('Written by an AI.');
    }
  });

  it('refuses a template without its markers', () => {
    expect(() => fillTemplate('<html></html>', {})).toThrow('lost its markers');
  });

  it('renders embedded CC images and linked non-CC figures in JSDOM', async () => {
    const render = async (license, image) => {
      const papers = new Map(material.papers);
      papers.set(A, { ...papers.get(A), license });
      const html = await buildPage(
        tidy([paper(A, { text: 'Text.\n\n[[S1.F1]]', figure: { id: 'S1.F1', caption: 'c' } })]),
        {
          run: '2026-12-24',
          day: { from: '2026-12-24', through: '2026-12-24', categories: ['stat.ME'] },
          grades: new Map([[A, { fit: 8, strength: 6, reason: 'Core topic' }]]),
          material: { ...material, papers },
          get: vi.fn(async () => image),
          log: () => {},
        }
      );
      const { window } = new JSDOM(html, {
        runScripts: 'dangerously',
        url: 'https://example.test/',
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      return window.document;
    };

    const openDoc = await render('http://creativecommons.org/licenses/by/4.0/', PNG);
    const openImg = openDoc.querySelector('figure.viz img');
    expect(openImg?.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
    expect(openDoc.querySelector('figure.viz figcaption').textContent).toContain('(CC BY 4.0)');

    const closedDoc = await render('http://arxiv.org/licenses/nonexclusive-distrib/1.0/', PNG);
    expect(closedDoc.querySelector('figure.viz img')).toBeNull();
    expect(closedDoc.querySelector('figure.viz figcaption a')?.getAttribute('href')).toBe(
      `https://arxiv.org/html/${A}#S1.F1`
    );
  });

  it('strips untrusted figure data in saved briefing pages', async () => {
    const html = await buildSavedPage({
      run: { run: '2026-12-24', categories: ['stat.ME'], screened: 1 },
      papers: new Map([
        [
          A,
          {
            id: A,
            title: `Title of ${A}`,
            authors: ['A. Author'],
            read: true,
            grades: { scale: 'fit-strength', fit: 8, strength: 6 },
            reason: 'Core topic',
          },
        ],
      ]),
      readings: new Map([[A, { read: 'full', text: 'Notes.' }]]),
      briefing: {
        headline: 'H',
        lede: 'L',
        themes: [
          {
            title: 'T',
            intro: 'I',
            papers: [
              {
                id: A,
                short: 'S',
                pitch: 'P',
                text: 'Text.\n\n[[S1.F1]]',
                figure: {
                  id: 'S1.F1',
                  caption: 'Cap',
                  label: 'Figure 1',
                  data: 'https://evil.example/track.png',
                  license: 'spoofed',
                },
              },
            ],
          },
        ],
        also: [],
        missed: [],
      },
    });
    const json = html.split('/* APARTURE-DATA-START */')[1].split('/* APARTURE-DATA-END */')[0];
    const data = JSON.parse(json);
    expect(first(data).figure).toEqual({
      id: 'S1.F1',
      caption: 'Cap',
      label: 'Figure 1',
      href: `https://arxiv.org/html/${A}#S1.F1`,
    });
  });
});
