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
  tidyBriefing,
  withChanges,
} from '../../../lib/daily/briefing.js';
import { buildPage, fillTemplate } from '../../../lib/daily/page.js';
import { buildSavedPage } from '../../../lib/daily/savedPage.js';
import { openWriter } from '../../../lib/daily/write.js';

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
      const next = replies[name];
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

  it('has the problems of both checks corrected, and stops when none is left', async () => {
    const { ask, briefing, gaps } = await finish(tidy([paper(A)]), {
      fact_check: { problems: [fault] },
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
      fact_check: { problems: [{ ...fault, field: 'text' }] },
      changes: { changes: [{ where: A, field: 'pitch', value: 'Weaker.' }] },
    });
    expect(asked(ask, 'changes')).toHaveLength(1);
    expect(gaps).toEqual([]);
  });

  it('takes a sentence with a new qualifier as corrected', async () => {
    const claim = 'First. The method, at 0.5 of the cost, beats every baseline.';
    const { ask, gaps } = await finish(tidy([paper(A, { more: claim.replace('0.5', 'half') })]), {
      fact_check: { problems: [{ ...fault, field: 'more', quote: 'beats every baseline' }] },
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
    const other = await build('http://creativecommons.org/licenses/by/4.0/', Buffer.from('<svg>'));
    expect(first(other.data).figure.data).toBeUndefined();
  });

  it('holds every screened paper, and text cannot end its data', async () => {
    const { html, data } = await build(null, null);
    expect(html).not.toContain('</script><b>');
    expect(data.headline).toBe('</script><b>');
    expect(data.counts).toEqual({ screened: 4, read: 2 });
    expect(data.all[0]).toEqual([A, `Title of ${A}`, 8, 6, 'Core topic']);
    expect(data.all[1]).toEqual([B, `Title of ${B}`, null, null, 'No grade.']);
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
