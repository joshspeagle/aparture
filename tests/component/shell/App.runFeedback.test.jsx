// Feedback, notes and briefings belong to the run that they were given on,
// and a test run stays a test run after it ends or the page is reloaded. The
// real pages, briefing client and dry-run mocks run over a small in-memory
// stand-in for the server.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor, fireEvent, within } from '@testing-library/react';
import { useAnalyzerStore, initialState } from '../../../stores/analyzerStore.js';
import { localDateStr } from '../../../lib/dates.js';

vi.mock('../../../lib/analyzer/pipeline.js', () => ({
  createAnalysisPipeline: () => ({
    startProcessing: vi.fn(),
    runDryRunTest: vi.fn(),
    runMinimalTest: vi.fn(),
    generateNotebookLM: vi.fn(),
    skipRemainingGates: vi.fn(),
  }),
}));

import App from '../../../components/shell/App.jsx';

const RUN_DATE = '2026-12-24';
const paper = (id, extra = {}) => ({
  id,
  arxivId: id,
  title: `Paper ${id}`,
  authors: ['A. Author'],
  abstract: 'An abstract.',
  relevanceScore: 7,
  finalScore: 7,
  scoreJustification: 'Close to the profile.',
  deepAnalysis: { summary: 'A summary.' },
  ...extra,
});
const PAPERS = [paper('2612.00001'), paper('2612.00002')];

const respond = (status, body) => ({ ok: status < 400, status, json: async () => body });
let requests;
let files;
let suggestion;

const store = () => useAnalyzerStore.getState();
const events = () =>
  JSON.parse(localStorage.getItem('aparture-feedback') ?? '{"events":[]}').events;
const suggestCalls = () => requests.filter((r) => r.path === '/api/suggest-profile');
const ready = () => waitFor(() => expect(store().reactContext.seenPapersReady).toBe(true));
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  localStorage.clear();
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  useAnalyzerStore.setState(initialState());
  store().msClear();
  useAnalyzerStore.setState({ isAuthenticated: true, password: 'pw' });
  requests = [];
  files = {};
  suggestion = { changes: [], noteChanges: [] };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(global, 'fetch').mockImplementation(async (url, init = {}) => {
    const path = String(url);
    const body = init.body ? JSON.parse(init.body) : null;
    requests.push({ path, body });
    if (path === '/api/suggest-profile') return respond(200, suggestion);
    if (path === '/api/briefings' && body) {
      files[body.entry.id] = body.entry;
      return respond(200, {});
    }
    if (path.startsWith('/api/briefings/')) {
      const file = files[path.split('/').pop()];
      return file ? respond(200, file) : respond(404, {});
    }
    if (path.startsWith('/api/briefings')) return respond(200, { ids: [], entries: [] });
    // Session files are lost, so a reload has the hot tier alone.
    if (path.startsWith('/api/sessions/')) return respond(404, {});
    return respond(200, {});
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  useAnalyzerStore.setState(initialState());
});

/** What a run leaves in the store. */
function landResults(results, stage = 'idle') {
  act(() => {
    store().setResults({
      allPapers: PAPERS,
      scoredPapers: PAPERS,
      availablePapers: PAPERS,
      finalRanking: PAPERS,
      runId: 'run-1',
      runDate: RUN_DATE,
      ...results,
    });
    store().setFilterResults({
      total: 2,
      yes: PAPERS.map((p) => ({ ...p, filterVerdict: 'YES', originalVerdict: 'YES' })),
    });
    store().setProcessing({ stage });
  });
}

const entry = (id, date, extra = {}) => ({
  id,
  date,
  timestamp: new Date(`${date}T12:00:00Z`).getTime(),
  archived: false,
  briefing: {
    executiveSummary: `Summary of ${id}`,
    themes: [{ title: 'Thin theme', argument: 'An argument.', paperIds: ['2612.00001'] }],
    papers: [{ arxivId: '2612.00001', title: 'Paper one', score: 8, onelinePitch: 'A pitch.' }],
  },
  generationMetadata: { testMode: false },
  ...extra,
});
/** Stores briefings, newest first. The first is the current one. */
function seedBriefings(...entries) {
  for (const e of entries) files[e.id] = e;
  localStorage.setItem('aparture-briefing-current', JSON.stringify(entries[0]));
  localStorage.setItem('aparture-briefing-index', JSON.stringify(entries));
}
const openPipeline = async () => {
  render(<App />);
  await ready();
  press('Pipeline');
};

describe('results of a finished test run', () => {
  it('after a reload, Generate Briefing stays mocked and saves a test briefing', async () => {
    const { unmount } = render(<App />);
    await ready();
    landResults({ fromDryRun: true, fromTestPapers: false });
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem('arxivAnalyzerState')).results.fromDryRun).toBe(true)
    );
    unmount();
    useAnalyzerStore.setState(initialState());

    await openPipeline();
    press(/Generate Briefing/);
    await waitFor(() => expect(Object.keys(files)).toHaveLength(1), { timeout: 10000 });
    expect(Object.values(files)[0]).toMatchObject({
      runId: 'run-1',
      date: RUN_DATE,
      generationMetadata: { testMode: true },
    });
    const paid = /analyze-pdf|synthesize|check-briefing|editor-questions|suggest-profile/;
    expect(requests.filter((r) => paid.test(r.path))).toEqual([]);
  }, 15000);

  it.each([['fromDryRun'], ['fromTestPapers']])(
    'feedback on results marked %s is test feedback, under a badge',
    async (flag) => {
      await openPipeline();
      landResults({ [flag]: true }, 'complete');
      expect(screen.getAllByText(/^TEST (DATA|MODE)$/)).toHaveLength(4);
      fireEvent.click(screen.getAllByTitle('Star this paper')[0]);
      fireEvent.click(screen.getAllByTitle('Dismiss this paper')[1]);
      act(() => store().setProcessing({ stage: 'pre-briefing-review' }));
      press('+ Add a comment');
      fireEvent.change(screen.getByLabelText('General comment'), { target: { value: 'A note' } });
      press('Continue to briefing →');
      expect(events().map((e) => e.type)).toEqual(['star', 'dismiss', 'general-comment']);
      for (const e of events()) {
        expect(e).toMatchObject({ testMode: true, runId: 'run-1', briefingDate: RUN_DATE });
      }
    }
  );

  it('a real briefing keeps its own summaries, stays the landing page, and is listed apart', async () => {
    const texts = { '2612.00001': 'REAL quick summary' };
    const mock = { '2612.00001': '[MOCK] quick summary' };
    seedBriefings(
      entry('dry', '2026-12-25', {
        generationMetadata: { testMode: true },
        quickSummariesById: mock,
      }),
      entry('real', '2026-12-24', { quickSummariesById: texts })
    );
    render(<App />);
    await ready();
    expect(await screen.findByText('Summary of real')).toBeInTheDocument();
    press('→ quick summary');
    expect(screen.getByText(/REAL quick summary/)).toBeInTheDocument();
    expect(screen.getAllByText(/\(test run\)/)).toHaveLength(1);
  });

  it('feedback on a Minimal API Test briefing is test feedback', async () => {
    seedBriefings(
      entry('min', '2026-12-25', {
        generationMetadata: { testMode: false, minimalTest: true },
        editorQuestions: [{ id: 'q1', text: 'More flows?', options: ['Yes', 'No'], evidence: [] }],
      })
    );
    render(<App />);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /Dec 25 *\(test run\)/ }));
    expect(await screen.findByText('TEST MODE · sample papers')).toBeInTheDocument();
    press('star');
    press('No');
    press(/feedback on this run/);
    fireEvent.change(screen.getByLabelText('Feedback on this run'), { target: { value: 'ok' } });
    press('save');
    expect(events().map((e) => [e.type, e.testMode, e.briefingDate])).toEqual([
      ['star', true, '2026-12-25'],
      ['answer', true, '2026-12-25'],
      ['scoped-feedback', true, '2026-12-25'],
    ]);
  });
});

describe('the run that feedback belongs to', () => {
  it('a second run on one day keeps its own bucket note and leaves the first alone', async () => {
    await openPipeline();
    const writeNote = (text) => {
      fireEvent.click(screen.getAllByRole('button', { name: /feedback on this bucket/ })[0]);
      fireEvent.change(screen.getByLabelText('Feedback on the YES bucket'), {
        target: { value: text },
      });
      press('save');
    };
    landResults();
    writeNote('First run');
    landResults({ runId: 'run-2' });
    expect(screen.queryByText(/First run/)).not.toBeInTheDocument();
    writeNote('Second run');
    expect(events().map((e) => [e.runId, e.text])).toEqual([
      ['run-1', 'First run'],
      ['run-2', 'Second run'],
    ]);
  });

  it('undoing a click at Gate 2 leaves no feedback, and an earlier star survives', async () => {
    const old = { id: 'old', type: 'star', arxivId: '2612.00002', timestamp: 1, runId: 'run-0' };
    localStorage.setItem('aparture-feedback', JSON.stringify({ events: [old] }));
    await openPipeline();
    landResults({}, 'score-review');
    const toggle = (id, name) => {
      const row = screen.getByTestId(`ms-row-${id}`);
      fireEvent.click(within(row).getByRole('button', { name }));
    };
    toggle('2612.00001', /dismiss/i);
    expect(events().map((e) => e.type)).toEqual(['star', 'dismiss']);
    toggle('2612.00001', /dismiss/i);
    toggle('2612.00002', /star/i);
    toggle('2612.00002', /star/i);
    expect(events()).toEqual([old]);
  });

  it('promoting a paper that has a star keeps the star', async () => {
    await openPipeline();
    landResults({ allAnalyzedPapers: PAPERS, finalRanking: [PAPERS[0]] }, 'pre-briefing-review');
    const cut = screen.getByText(/Show 1 more/).closest('details');
    fireEvent.click(within(cut).getByTitle('Star this paper'));
    fireEvent.click(within(cut).getByText('★ promote to briefing'));
    expect(events().map((e) => [e.type, e.arxivId])).toEqual([['star', '2612.00002']]);
    expect(store().results.finalRanking).toHaveLength(2);
  });

  it('a comment on an archived briefing carries the date of that briefing', async () => {
    seedBriefings(entry('b1', '2026-12-01', { runId: 'run-b1' }));
    render(<App />);
    await ready();
    await screen.findByText('Summary of b1');
    press('+ Add a comment');
    fireEvent.change(screen.getByLabelText('General comment'), { target: { value: 'Thin' } });
    press('Save');
    expect(events()[0]).toMatchObject({
      briefingId: 'b1',
      runId: 'run-b1',
      briefingDate: '2026-12-01',
    });
    expect(localDateStr()).not.toBe('2026-12-01');
  });
});

describe('proposals and history of a named profile', () => {
  const star = { id: 'star', type: 'star', arxivId: '2612.00001', timestamp: 5, briefingDate: 'd' };
  const profileText = () => JSON.parse(localStorage.getItem('aparture-profile')).content;
  const pending = () => events().filter((e) => !e.incorporatedAt).length;
  const change = (content) => ({
    id: 'c1',
    rationale: 'A star.',
    eventIds: ['star'],
    edit: { type: 'insert', anchor: 'I study stars.', content },
  });

  beforeEach(() => {
    const snapshot = (content) => ({ content, notes: [], updatedAt: 1 });
    localStorage.setItem(
      'aparture-profile',
      JSON.stringify({ ...snapshot('I study stars.'), lastFeedbackCutoff: 0, revisions: [] })
    );
    localStorage.setItem(
      'aparture-profiles',
      // The anchor of the proposal occurs in both.
      JSON.stringify({
        Default: snapshot('I study stars.'),
        Teaching: snapshot('I study stars. For a course.'),
      })
    );
    localStorage.setItem('aparture-active-profile', 'Default');
    localStorage.setItem('aparture-feedback', JSON.stringify({ events: [star] }));
    suggestion = { changes: [change(' And flows.')], noteChanges: [] };
  });

  const switchTo = (name) =>
    fireEvent.change(screen.getByLabelText('Active profile'), { target: { value: name } });
  const rename = (name) => {
    press('Rename');
    fireEvent.change(screen.getByLabelText('Rename profile'), { target: { value: name } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Rename' })[1]);
  };
  const suggest = async () => {
    press('Suggest improvements →');
    press('Generate suggestion');
    return within(await screen.findByRole('dialog')).findByText('A star.');
  };
  const closeDialog = () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

  it('a proposal waits for the profile it was made for, also under a new name', async () => {
    render(<App />);
    await ready();
    press('Profile');
    await suggest();
    closeDialog();
    switchTo('Teaching');
    press('Suggest improvements →');
    expect(screen.queryByText('A star.')).not.toBeInTheDocument();
    closeDialog();

    // A proposal for the second profile does not replace the first one.
    suggestion = { changes: [change(' And comets.')], noteChanges: [] };
    await suggest();
    closeDialog();
    switchTo('Default');
    rename('Research');
    press('Suggest improvements →');
    press('Apply 1 of 1 change');
    expect(profileText()).toBe('I study stars. And flows.');
    expect(pending()).toBe(0);
    switchTo('Teaching');
    press('Suggest improvements →');
    expect(screen.getByText('And comets.')).toBeInTheDocument();
    expect(suggestCalls()).toHaveLength(2);
  });

  it('the history lists the active profile alone, and undoing a revert restores the feedback', async () => {
    let clock = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));
    render(<App />);
    await ready();
    press('Profile');
    await suggest();
    press('Apply 1 of 1 change');
    expect(pending()).toBe(0);
    press(/^History/);
    const reverts = () => screen.queryAllByRole('button', { name: /Revert to the text before/ });
    fireEvent.click(reverts()[0]);
    expect(profileText()).toBe('I study stars.');
    expect(pending()).toBe(1);
    fireEvent.click(reverts()[0]);
    expect(profileText()).toBe('I study stars. And flows.');
    expect(pending()).toBe(0);
    expect(reverts()).toHaveLength(3);

    switchTo('Teaching');
    expect(reverts()).toHaveLength(0);
    expect(screen.getByText('No revisions yet.')).toBeInTheDocument();
    // The text of a deleted profile stays within reach, under its name.
    switchTo('Default');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    press('Delete');
    // Its three changes, the switch away from it, and the deletion.
    expect(screen.getAllByText(/from the deleted profile .Default./)).toHaveLength(5);
    fireEvent.click(reverts()[0]);
    expect(profileText()).toBe('I study stars. And flows.');
  });

  it('a proposal goes with its deleted profile', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<App />);
    await ready();
    press('Profile');
    await suggest();
    closeDialog();
    press('Delete');
    press('Save as…');
    fireEvent.change(screen.getByLabelText('New profile name'), { target: { value: 'Default' } });
    press('Save');
    expect(localStorage.getItem('aparture-active-profile')).toBe('Default');
    press('Suggest improvements →');
    expect(screen.queryByText('A star.')).not.toBeInTheDocument();
  });

  it('a revert leaves the feedback that a deleted profile used', async () => {
    const revision = (createdAt, profileName) => ({
      content: 'Older text.',
      notes: [],
      createdAt,
      profileName,
      lastFeedbackCutoff: 0,
      source: 'suggested',
    });
    localStorage.setItem(
      'aparture-profile',
      JSON.stringify({
        content: 'I study stars.',
        notes: [],
        updatedAt: 1,
        lastFeedbackCutoff: 0,
        revisions: [revision(20, 'Gone'), revision(10, 'Default')],
      })
    );
    const used = (id, incorporatedAt) => ({ ...star, id, arxivId: id, incorporatedAt });
    localStorage.setItem(
      'aparture-feedback',
      JSON.stringify({ events: [used('gone', 20), used('own', 10)] })
    );
    render(<App />);
    await ready();
    press('Profile');
    press(/^History/);
    fireEvent.click(screen.getAllByRole('button', { name: /Revert to the text before/ })[1]);
    expect(profileText()).toBe('Older text.');
    expect(events().map((e) => [e.id, Boolean(e.incorporatedAt)])).toEqual([
      ['gone', true],
      ['own', false],
    ]);
  });

  it('a general comment reaches the suggestion with the themes and pitches it is about', async () => {
    const comment = { type: 'general-comment', text: 'Thin', briefingDate: '2026-12-01' };
    localStorage.setItem(
      'aparture-feedback',
      JSON.stringify({
        events: [
          { ...comment, id: 'g1', timestamp: 1, briefingId: 'old' },
          { ...comment, id: 'g2', timestamp: 2, briefingId: 'lost' },
        ],
      })
    );
    seedBriefings(
      entry('new', '2026-12-24'),
      entry('old', '2026-12-01'),
      entry('lost', '2026-11-30')
    );
    delete files.lost;
    render(<App />);
    await ready();
    press('Profile');
    await suggest();
    const { briefings } = suggestCalls()[0].body;
    expect(briefings.old.themes[0]).toMatchObject({
      title: 'Thin theme',
      argument: 'An argument.',
    });
    expect(briefings.old.papers[0].onelinePitch).toBe('A pitch.');
    expect(briefings.lost).toMatchObject({ executiveSummary: 'Summary of lost', themes: [] });
  });
});
