// Briefings read back from the memory folder: old ones of the app before 2026-12 from
// reports/briefings, those of runs, and what the page and the podcast make of them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { listBriefings, pageOfBriefing } from '../../lib/daily/briefings.js';
import { podcastInput } from '../../lib/daily/podcastInput.js';
import { countPastBriefings, loadPastBriefings } from '../../lib/memory/pastBriefings.js';
import { saveRun } from '../../lib/memory/saveRun.js';

let root;
let dir;
const write = (name, content) => {
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
};
const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
const lines = (name) => read(name).trim().split('\n').map(JSON.parse);

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'aparture-saved-'));
  dir = path.join(root, 'memory');
  vi.stubEnv('APARTURE_REPORTS_DIR', path.join(root, 'reports'));
  write('memory/config.json', { format: 1, categories: ['stat.ME'] });
  write('memory/profile.md', 'I study stars.\n');
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

const [A, B, C] = ['2606.00001', '2606.00002', '2606.00003'];
const NOON = Date.parse('2026-06-02T12:00:00Z');

/** A briefing as the app before 2026-12 saved it: A is in a theme, B in none, C was screened out. */
function oldBriefing(fields = {}) {
  const paper = (arxivId, more) => ({ arxivId, title: `Title of ${arxivId}`, ...more });
  const read = { deepAnalysis: { summary: 's' }, finalScore: 9, relevanceScore: 8 };
  const card = (id) => paper(id, { onelinePitch: `Pitch of ${id}`, whyMatters: 'It matters.' });
  return {
    date: '2026-06-02',
    timestamp: NOON,
    briefing: {
      executiveSummary: 'A day of streams.',
      themes: [{ title: 'Streams', argument: 'They are wide.', paperIds: [A, '2606.09999'] }],
      papers: [card(A), card(B)],
    },
    pipelineArchive: {
      filterResults: {
        yes: [paper(A), paper(B)],
        no: [paper(C, { originalVerdict: 'YES', filterVerdict: 'NO', abstract: 'Dust.' })],
      },
      finalRanking: [paper(A, read), paper(B, read)],
    },
    fullReportsById: { [A]: '# Report\n\nIt has 78 fields.' },
    generationMetadata: {
      pdfModel: 'old-model',
      filterVerdictCounts: { yes: 2, no: 1 },
      hallucinationCheck: { flaggedClaims: [{}] },
    },
    ...fields,
  };
}

describe('the briefings of an earlier version', () => {
  it('come into the folder once, without test runs, and with the grades of their session', async () => {
    write('reports/briefings/brief-1.json', oldBriefing());
    write('reports/briefings/dry.json', oldBriefing({ generationMetadata: { testMode: true } }));
    write('reports/briefings/small.json', oldBriefing({ testRun: true }));
    write('reports/briefings/cut-off.json', '{"date": "2026-06');
    write('reports/briefings/other.json', { date: '2026-06-02' });
    write('reports/sessions/s1.json', {
      results: {
        finalRanking: [{ arxivId: B }, { arxivId: A }],
        scoredPapers: [{ arxivId: C, relevanceScore: 3, scoreJustification: 'Dust\nalone' }],
      },
    });
    write('reports/sessions/s2.json', {
      results: {
        finalRanking: [{ arxivId: A }],
        scoredPapers: [{ arxivId: C, relevanceScore: 10 }],
      },
    });
    const unread = ['cut-off.json', 'other.json'];
    expect(await countPastBriefings(dir)).toBe(1);
    expect(await loadPastBriefings(dir)).toEqual({ added: 1, unread });
    expect(await countPastBriefings(dir)).toBe(0);
    expect(await loadPastBriefings(dir)).toEqual({ added: 0, unread });

    expect(fs.readdirSync(path.join(dir, 'runs'))).toEqual(['2026-06-02']);
    const papers = lines('runs/2026-06-02/papers.jsonl');
    expect(papers.find(({ id }) => id === C)).toMatchObject({
      verdict: 'NO',
      grades: { scale: 'single-2026', abstract: 3 },
      reason: 'Dust alone',
      shown: false,
    });
    expect(papers.find(({ id }) => id === A)).toMatchObject({ read: true, shown: true });
    expect(read(`notes/${A}.md`)).toContain('78 fields');
    // The reader had changed the filter's verdict on C.
    expect(lines('feedback.jsonl')).toEqual([
      expect.objectContaining({ type: 'verdict-change', id: C, from: 'YES', to: 'NO' }),
    ]);
  });

  it('keep their papers when they were saved without an archive', async () => {
    write('reports/briefings/brief-1.json', oldBriefing({ pipelineArchive: undefined }));
    await loadPastBriefings(dir);
    const papers = lines('runs/2026-06-02/papers.jsonl');
    expect(papers.map(({ id, title, read: isRead }) => [id, title, isRead])).toEqual([
      [A, `Title of ${A}`, true],
      [B, `Title of ${B}`, false],
    ]);
    expect((await podcastInput(dir, '2026-06-02')).papers[0].fullReport).toContain('78 fields');
  });

  it('come from the browser too when they never reached the disk', async () => {
    write('reports/briefings/brief-1.json', oldBriefing());
    const unsaved = [
      { id: 'brief-1', ...oldBriefing() },
      { id: 'brief-2', ...oldBriefing({ date: '2026-06-03' }) },
    ];
    expect(await loadPastBriefings(dir, unsaved)).toEqual({ added: 2, unread: [] });
    expect(await loadPastBriefings(dir, unsaved)).toEqual({ added: 0, unread: [] });
    expect((await podcastInput(dir, '2026-06-03')).id).toBe('brief-2');
  });

  it('come in without a damaged one', async () => {
    write('reports/briefings/bad.json', oldBriefing({ timestamp: 'no time' }));
    write('reports/sessions/s1.json', { results: { finalRanking: [null] } });
    write('reports/briefings/cut-off.json', '{');
    write(
      'reports/briefings/brief-1.json',
      oldBriefing({ pipelineArchive: { finalRanking: [null] } })
    );
    const { added, unread } = await loadPastBriefings(dir);
    expect(added + unread.length).toBe(3);
    expect(unread).toEqual(expect.arrayContaining(['bad.json', 'cut-off.json']));
    // The browser still has a whole copy of the file that was cut off.
    const copy = await loadPastBriefings(dir, [{ id: 'cut-off', ...oldBriefing() }]);
    expect(copy.added).toBe(1);
    expect(copy.unread).not.toContain('cut-off.json');
  });

  it('get a number when two are of one day, the earlier one first', async () => {
    write('reports/briefings/a.json', oldBriefing({ timestamp: NOON + 1 }));
    write('reports/briefings/b.json', oldBriefing());
    await loadPastBriefings(dir);
    const sources = ['2026-06-02', '2026-06-02-2'].map(
      (id) => JSON.parse(read(`runs/${id}/run.json`)).source
    );
    expect(sources).toEqual(['reports/briefings/b.json', 'reports/briefings/a.json']);
  });
});

/** A run in today's form: A is explained with a figure, B is listed, and C has an older grade. */
async function saveNewRun({ run = '2026-06-05', title = 'A title', notes, briefing } = {}) {
  const paper = (id, more) => ({
    id,
    title: `${title} ${id}`,
    authors: ['A. Author', 'B. Author', 'C. Author'],
    abstract: 'Text.',
    grades: { scale: 'fit-strength', fit: 8, strength: 6 },
    reason: title,
    read: id === A,
    shown: id === A,
    ...more,
  });
  const entry = {
    id: A,
    short: title,
    pitch: title,
    text: `It cites [the other](${B}) and [a page](https://example.org).\n\n[[S1.F1]]\n\nA width of $x_{[[1]]}$.`,
    more: title,
    figure: { id: 'S1.F1', caption: title },
  };
  const text = `# ${title} ${A}\n\narXiv:${A}. Run ${run}, model m. Read: part.\n\n${notes ?? title}`;
  await saveRun(
    dir,
    { run, key: run, form: 'app', screened: 3, categories: ['stat.ME'], models: {}, gaps: [] },
    {
      papers: [paper(A), paper(B), paper(C, { grades: { scale: 'single-2026', abstract: 3 } })],
      notes: new Map([[A, text]]),
      briefing: {
        headline: title,
        lede: title,
        themes: [{ title, intro: title, papers: [entry] }],
        also: [{ id: B, line: title }],
        ...briefing,
      },
    }
  );
}

/** The page as a browser draws it. A script error fails the test. */
async function draw(run) {
  const { html } = await pageOfBriefing(dir, run);
  const errors = [];
  const virtualConsole = new VirtualConsole().on('jsdomError', (error) => errors.push(error));
  const { window } = new JSDOM(html, { runScripts: 'dangerously', virtualConsole });
  const { document } = window;
  document.querySelector('#all details').dispatchEvent(new window.Event('toggle'));
  expect(errors).toEqual([]);
  const textOf = (selector) =>
    [...document.querySelectorAll(selector)].map((element) => element.textContent);
  return { window, document, textOf };
}

describe('the page of a saved run', () => {
  it('shows a run of today with its notes, and links to its figure', async () => {
    await saveNewRun();
    const { document, textOf } = await draw('2026-06-05');
    expect(textOf('h1')).toEqual(['A title']);
    expect(textOf('article h3')).toEqual(['1. A title']);
    expect(textOf('article .by')[0]).toMatch(/A\. Author et al\..*in part/);
    expect(textOf('article .score summary')[0]).toMatch(/Fit\s+8\.0.*Strength\s+6\.0/);
    // The profile can have changed since, so an old run does not show it.
    expect(document.querySelector('#profile')).toBeNull();
    expect(document.querySelector('figure a').href).toBe(`https://arxiv.org/html/${A}#S1.F1`);
    expect(textOf('.all li')).toHaveLength(3);
    expect(textOf('.all li').at(-1)).toContain('Grade 3 of 10. A title');
  });

  it('shows a briefing of the app before 2026-12', async () => {
    write('reports/briefings/brief-1.json', oldBriefing());
    await loadPastBriefings(dir);
    const { textOf } = await draw('2026-06-02');
    expect(textOf('h1')).toEqual(['Streams']);
    expect(textOf('.theme h2')).toEqual(['Streams', 'Other papers']);
    expect(textOf('article .pitch')).toEqual([`Pitch of ${A}`, `Pitch of ${B}`]);
    expect(textOf('article .notes')[0]).toContain('78 fields');
    expect(textOf('.gaps')[0]).toContain('could not confirm 1 of its claims');
  });

  it('keeps an old paper whose number came with a version', async () => {
    const old = oldBriefing();
    const versioned = JSON.parse(JSON.stringify(old).replaceAll(B, `${B}v2`));
    write('reports/briefings/brief-1.json', versioned);
    await loadPastBriefings(dir);
    const { textOf } = await draw('2026-06-02');
    expect(textOf('article .pitch').join(' ')).toContain(`Pitch of ${B}`);
  });

  it('lists the papers of a report that kept no briefing, the best first', async () => {
    write('memory/runs/2025-10-01/run.json', {
      run: '2025-10-01',
      form: 'loaded',
      screened: null,
      categories: ['stat.ME'],
      gaps: ['The abstracts were not saved.'],
    });
    const paper = (id, full) => ({
      ...{ id, title: `Title of ${id}`, authors: [], reason: '', read: true, shown: full > 5 },
      grades: { scale: 'single-2025', full },
    });
    const papers = [paper(A, 7), paper(B, 9), paper(C, 2)];
    write('memory/runs/2025-10-01/papers.jsonl', papers.map((p) => JSON.stringify(p)).join('\n'));
    const { textOf } = await draw('2025-10-01');
    expect(textOf('h1')).toEqual(['Report of 2025-10-01']);
    expect(textOf('article h3')).toEqual([`1. Title of ${B}`, `2. Title of ${A}`]);
    expect(textOf('.gaps')[0]).toContain('The abstracts were not saved.');
  });

  it('says that a drawing of the skill is on another page', async () => {
    const lede = 'It is easy to see.\n\n[[v-lead]]\n\nThe end.';
    const visuals = [{ id: 'v-lead', title: 'Estimates move', note: 'The dot is the estimate.' }];
    await saveNewRun({ briefing: { lede, visuals } });
    const { textOf } = await draw('2026-06-05');
    expect(textOf('.lede figure h4')).toEqual(['Estimates move']);
    expect(textOf('.lede figcaption')).toEqual([
      'This drawing is only on the page that the agent skill made for this run.',
    ]);
  });

  it.each([
    [String.raw`p(\{d_i\} \mid \theta)`, 'p({di} | θ)'],
    [String.raw`\left\{x\right\}`, '{x}'],
    [String.raw`\frac{\{a\}}{b}`, '({a})/b'],
    [String.raw`N_{\mathrm{a\_b}} = 5\% \& \#1`, 'Na_b = 5% & #1'],
  ])('shows %s as text until the mathematics has loaded', async (formula, plain) => {
    await saveNewRun({ briefing: { headline: `$${formula}$` } });
    const { textOf } = await draw('2026-06-05');
    expect(textOf('h1')[0].replace(/\s+/g, ' ')).toBe(plain);
  });

  it('is safe from the text of a paper, its notes and the briefing', async () => {
    const hostile = `</script><script>hacked = 1</script><img src=x onerror="hacked = 1">\u2028$1 $&`;
    const edit = { file: 'profile.md', find: hostile, replace: hostile, why: hostile };
    const question = { text: hostile, options: [hostile, 'No'] };
    await saveNewRun({ title: hostile, briefing: { edit, question } });
    const { window, document, textOf } = await draw('2026-06-05');
    const scripts = (page) => page.querySelectorAll('script:not([src])').length;
    const plain = new JSDOM(fs.readFileSync('.claude/skills/aparture/page/template.html', 'utf8'));
    expect(scripts(document)).toBe(scripts(plain.window.document));
    expect(document.querySelector('img')).toBeNull();
    expect(window.hacked).toBeUndefined();
    expect(textOf('h1')[0]).toContain('</script><script>hacked = 1</script><img src=x');
    expect(textOf('article .notes').join('')).toContain('<img src=x');
  });
});

it('lists every briefing, the newest first, without a damaged run', async () => {
  for (const run of ['2026-06-05-10', '2026-06-05-2', '2026-06-05']) await saveNewRun({ run });
  write('reports/briefings/brief-1.json', oldBriefing());
  await loadPastBriefings(dir);
  write('memory/runs/2026-06-06/run.json', '{');
  fs.mkdirSync(path.join(dir, 'runs/2026-06-07')); // did not finish
  const page = { page: 'x', run: '2026-06-05', key: '2026-06-05', spent: 1.5 };
  write('reports/runs/2026-06-05/run.json', page);
  expect(await listBriefings(dir)).toEqual([
    { run: '2026-06-05-10', headline: 'A title', screened: 3, spent: null },
    { run: '2026-06-05-2', headline: 'A title', screened: 3, spent: null },
    { run: '2026-06-05', headline: 'A title', screened: 3, spent: 1.5 },
    { run: '2026-06-02', headline: 'Streams', screened: 3, spent: null },
  ]);
});

describe('the input of a podcast', () => {
  it('has the notes of its own run, and texts without figures and links between papers', async () => {
    await saveNewRun({ run: '2026-06-05', notes: 'The first reading.' });
    await saveNewRun({ run: '2026-06-06', notes: 'The second reading.' });
    write('memory/learned.md', '## Selection\n\n- No maps\n\n## Podcast\n\n- Speak slowly\n');
    const reaction = (type, more) => ({ at: '2026-06-06T10:00:00Z', type, id: A, ...more });
    const reactions = [
      reaction('star'),
      reaction('comment', { text: 'Compare with SBI.' }),
      reaction('dismiss', { id: B, text: 'Not my topic' }),
    ];
    write('memory/feedback.jsonl', reactions.map((r) => `${JSON.stringify(r)}\n`).join(''));

    const input = await podcastInput(dir, '2026-06-05');
    expect(input).toMatchObject({
      id: '2026-06-05',
      profile: 'I study stars.\n',
      podcastNotes: ['Speak slowly'],
    });
    const [told, listed] = input.papers;
    expect(told).toMatchObject({
      arxivId: A,
      readStatus: 'text only, in part',
      fullReport: 'The first reading.',
      engagement: { starred: true, dismissed: false, comments: ['Compare with SBI.'] },
    });
    expect(listed).toMatchObject({
      arxivId: B,
      readStatus: 'abstract only',
      fullReport: '',
      engagement: { starred: false, dismissed: true, comments: ['Not my topic'] },
    });
    const { papers, themes } = input.briefing;
    expect(papers.map(({ arxivId }) => arxivId)).toEqual([A]);
    expect(papers[0].whyMatters).toBe(
      'It cites the other and [a page](https://example.org).\n\nA width of $x_{[[1]]}$.\n\nA title'
    );
    expect(themes.map(({ paperIds }) => paperIds)).toEqual([[A], [B]]);
  });

  it('takes an old briefing under the name that its episode has', async () => {
    write('reports/briefings/brief-1.json', oldBriefing());
    await loadPastBriefings(dir);
    const { id, date, papers } = await podcastInput(dir, '2026-06-02');
    expect({ id, date }).toEqual({ id: 'brief-1', date: '2026-06-02' });
    expect(papers.map(({ arxivId }) => arxivId)).toEqual([A, B]);
    expect(papers[0].fullReport).toContain('78 fields');
  });
});
