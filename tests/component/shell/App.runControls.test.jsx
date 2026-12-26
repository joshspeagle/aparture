// Start, Pause and Stop in the states where they used to mislead: while a
// briefing is written on request, and at a review gate. The real pipeline and
// pages are rendered, and only the server is mocked.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor, fireEvent } from '@testing-library/react';
import { useAnalyzerStore, initialState } from '../../../stores/analyzerStore.js';
import App from '../../../components/shell/App.jsx';

const store = () => useAnalyzerStore.getState();
const button = (name) => screen.queryByRole('button', { name });
const respond = (body) => ({ ok: true, status: 200, json: async () => body });

let writing; // the open request to the briefing writer: {resolve, signal}
let saved;

beforeEach(() => {
  window.localStorage.clear();
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  writing = null;
  saved = 0;
  const paper = { id: 'a', arxivId: '2612.00001', title: 'Paper one', authors: [], abstract: '' };
  useAnalyzerStore.setState(initialState());
  useAnalyzerStore.setState({
    isAuthenticated: true,
    password: 'pw',
    results: {
      runId: 'r1',
      runDate: '2026-12-25',
      allPapers: [paper],
      scoredPapers: [{ ...paper, relevanceScore: 8 }],
      finalRanking: [{ ...paper, finalScore: 8 }],
    },
  });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(global, 'fetch').mockImplementation((url, { method, signal } = {}) => {
    if (url === '/api/synthesize') {
      return new Promise((resolve, reject) => {
        writing = { resolve, signal };
        signal.addEventListener('abort', () => reject(signal.reason));
      });
    }
    if (url === '/api/briefings' && method === 'POST') saved += 1;
    if (url === '/api/check-briefing') {
      return Promise.resolve(respond({ verdict: 'NO', justification: 'grounded' }));
    }
    return Promise.resolve(respond({ ids: [], entries: [], questions: [] }));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  useAnalyzerStore.setState(initialState());
});

async function startWriting() {
  render(<App />);
  await waitFor(() => expect(store().reactContext.seenPapersReady).toBe(true));
  fireEvent.click(button('Pipeline'));
  fireEvent.click(button('Generate Briefing'));
  await waitFor(() => expect(writing).not.toBeNull());
}

it('the papers are called a shortlist once all of them are read', async () => {
  const [ranked] = store().results.finalRanking;
  store().setResults({ finalRanking: [ranked, { ...ranked, id: 'b', finalScore: undefined }] });
  render(<App />);
  fireEvent.click(button('Pipeline'));
  expect(screen.getByText('Papers to Analyze (2)')).toBeInTheDocument();
  act(() => store().setResults({ finalRanking: [ranked] }));
  expect(screen.getByText('Final Shortlist (1)')).toBeInTheDocument();
});

describe('while a briefing is written on request', () => {
  it('no run can start, and Stop ends the writing', async () => {
    await startWriting();
    expect(button('Start Analysis')).toBeNull();
    expect(button('+ New Briefing')).toBeDisabled();
    expect(button('Pause')).toBeNull();

    await act(async () => fireEvent.click(button('Stop')));
    expect(writing.signal.aborted).toBe(true);
    expect(saved).toBe(0);
    expect(store().briefingUI.synthesisError).toBeNull();
    expect(button('Start Analysis')).toBeInTheDocument();
    expect(button('Generate Briefing')).toBeEnabled();
  });

  it('a run can start again once the briefing is saved', async () => {
    store().setProcessing({ stage: 'complete' });
    await startWriting();
    writing.resolve(respond({ briefing: { executiveSummary: 'e', themes: [], papers: [] } }));
    await waitFor(() => expect(saved).toBe(1));
    await waitFor(() => expect(store().processing.isRunning).toBe(false));
    expect(button('+ New Briefing')).toBeEnabled();
    fireEvent.click(button('Pipeline'));
    expect(screen.getByText('Briefing generated')).toBeInTheDocument();
  });

  it('a failure shows on the other pages until the reader has opened Pipeline', async () => {
    await startWriting();
    const line = () => screen.queryByText('The Pipeline page shows an error.');
    fireEvent.click(button('Settings'));
    expect(line()).toBeNull();
    await act(async () => writing.resolve({ ok: false, status: 400, json: async () => ({}) }));
    expect(line()).toBeInTheDocument();
    fireEvent.click(button('Open Pipeline'));
    fireEvent.click(button('Settings'));
    expect(line()).toBeNull();
  });

  it('the errors of a new run show although an earlier one was seen', async () => {
    await startWriting();
    await act(async () => writing.resolve({ ok: false, status: 400, json: async () => ({}) }));
    fireEvent.click(button('Settings'));
    act(() => store().setProcessing({ errors: [] }));
    act(() => store().addError('from the next run'));
    expect(screen.getByText('The Pipeline page shows an error.')).toBeInTheDocument();
  });

  it('errors that came while Pipeline was open are named when the briefing opens itself', async () => {
    await startWriting();
    act(() => store().addError('Failed to analyze paper "Paper two"'));
    expect(screen.queryByText(/^The Pipeline page shows/)).toBeNull();
    writing.resolve(respond({ briefing: { executiveSummary: 'e', themes: [], papers: [] } }));
    await waitFor(() => expect(saved).toBe(1));
    expect(await screen.findByText('The Pipeline page shows an error.')).toBeInTheDocument();
    fireEvent.click(button('Open Pipeline'));
    fireEvent.click(button('Settings'));
    expect(screen.queryByText(/^The Pipeline page shows/)).toBeNull();
  });

  it.each([
    ['Stop', () => fireEvent.click(button('Stop'))],
    ['a failure', () => writing.resolve({ ok: false, status: 400, json: async () => ({}) })],
  ])('the stage bar starts empty, and %s brings the results back as they were', async (_, end) => {
    store().setProcessing({ stage: 'complete', progress: { current: 30, total: 30 } });
    await startWriting();
    expect(screen.getByText('Generating briefing...')).toBeInTheDocument();
    expect(screen.queryByText('30 / 30')).toBeNull();

    await act(async () => end());
    await waitFor(() => expect(store().processing.isRunning).toBe(false));
    expect(screen.getByText(/Final Shortlist \(/)).toBeInTheDocument();
    expect(screen.getByText('No briefing for this run')).toBeInTheDocument();
    expect(screen.queryByText('Briefing generated')).toBeNull();
  });

  it('a session file that arrives meanwhile is still restored', async () => {
    window.localStorage.setItem(
      'arxivAnalyzerState',
      JSON.stringify({
        sessionId: 's1',
        password: 'pw',
        results: { finalRanking: store().results.finalRanking },
      })
    );
    store().setResults({ allPapers: [], scoredPapers: [] });
    let answer;
    const server = global.fetch.getMockImplementation();
    global.fetch.mockImplementation((url, options) =>
      url === '/api/sessions/s1'
        ? new Promise((resolve) => (answer = resolve))
        : server(url, options)
    );
    await startWriting();
    await act(async () => answer(respond({ results: { allPapers: [{ id: 'a' }] } })));
    expect(store().results.allPapers).toEqual([{ id: 'a' }]);
  });
});

describe('calls that a provider declined', () => {
  const decline = () => act(() => store().addRefusal({ stage: 'pdf', scope: 'Paper one' }));
  // The Podcast card has a status line of its own under a briefing.
  const notices = () =>
    screen
      .queryAllByRole('status')
      .filter((n) => !n.closest('.podcast-card'))
      .map((n) => n.firstChild.textContent);
  const openSettings = () => {
    render(<App />);
    fireEvent.click(button('Settings'));
  };

  it('show on the other pages until the reader has opened Pipeline', () => {
    openSettings();
    decline();
    expect(notices()).toEqual(['The Pipeline page shows a call declined by a safety classifier.']);
    decline();
    expect(notices()).toEqual(['The Pipeline page shows 2 calls declined by a safety classifier.']);
    fireEvent.click(button('Open Pipeline'));
    expect(screen.getByText('2 calls declined by a safety classifier')).toBeInTheDocument();
    fireEvent.click(button('Settings'));
    expect(notices()).toEqual([]);
  });

  it('are named when a finished briefing takes the reader away from Pipeline', async () => {
    await startWriting();
    decline();
    expect(notices()).toEqual([]);
    writing.resolve(respond({ briefing: { executiveSummary: 'e', themes: [], papers: [] } }));
    await waitFor(() => expect(saved).toBe(1));
    expect(notices()).toEqual(['The Pipeline page shows a call declined by a safety classifier.']);
  });

  it('share one notice with the error of a run that stopped at one', () => {
    openSettings();
    decline();
    act(() => store().addError('Run halted: anthropic declined PDF analysis'));
    expect(notices()).toEqual(['The Pipeline page shows an error.']);
    fireEvent.click(button('Open Pipeline'));
    fireEvent.click(button('Settings'));
    expect(notices()).toEqual([]);
  });

  it.each(['fromDryRun', 'fromTestPapers'])('name the test run (%s)', (flag) => {
    store().setResults({ [flag]: true });
    openSettings();
    decline();
    expect(notices()).toEqual([
      'The Pipeline page shows a call of a test run declined by a safety classifier.',
    ]);
  });
});

it('the notice about a new briefing goes when a later run starts', async () => {
  render(<App />);
  await waitFor(() => expect(store().reactContext.seenPapersReady).toBe(true));
  fireEvent.click(button('Settings'));
  await act(() =>
    store().reactContext.saveBriefing('2026-12-25', { executiveSummary: 'e', papers: [] }, {})
  );
  const notice = () => screen.queryByText('Your new briefing is ready.');
  expect(notice()).toBeInTheDocument();
  await act(async () => fireEvent.click(button('+ New Briefing')));
  expect(store().processingTiming.startTime).toBeInstanceOf(Date);
  expect(notice()).toBeNull();
  act(() => {
    store().setProcessing({ isRunning: false });
  });
  fireEvent.click(button('Settings'));
  expect(notice()).toBeNull();
});

describe('the pages', () => {
  it.each([
    ['the main area', () => document.querySelector('.shell-main')],
    ['the document, on a phone', () => document.documentElement],
  ])('open at the top of %s', (_label, scroller) => {
    render(<App />);
    fireEvent.click(button('Pipeline'));
    scroller().scrollTop = 3000;
    fireEvent.click(button('Settings'));
    expect(scroller().scrollTop).toBe(0);
  });

  it('count a paper scored 0 as scored and a paper without a score as unscored', () => {
    const [scored, zero, unscored] = ['a', 'b', 'c'].map((id) => ({ id, title: id, authors: [] }));
    store().setProcessing({ stage: 'complete' });
    store().setResults({
      scoredPapers: [{ ...scored, relevanceScore: 8 }],
      failedPapers: [zero, { ...unscored, notScored: true }],
    });
    store().setFilterResults({ total: 3, yes: [scored, zero, unscored], maybe: [], no: [] });
    render(<App />);
    fireEvent.click(button('Pipeline'));
    expect(screen.getByText('2 papers scored, 1 of them 0.0')).toBeInTheDocument();
    expect(screen.getByText('(2 scored)')).toBeInTheDocument();
  });
});

describe('at a review gate', () => {
  const at = (stage, isPaused = false) =>
    act(async () => store().setProcessing({ isRunning: true, stage, isPaused }));

  it.each(['filter-review', 'score-review', 'pre-briefing-review'])(
    '%s offers neither Pause nor Resume, which would release it',
    async (stage) => {
      render(<App />);
      fireEvent.click(button('Pipeline'));
      await at('Filtering');
      expect(button('Pause')).toBeInTheDocument();
      await at(stage);
      expect(button('Pause')).toBeNull();
      // Pause was pressed while the last batch of the stage was running.
      await at(stage, true);
      expect(button('Resume')).toBeNull();
    }
  );

  it('every other page links to it, and the Pipeline page opens at the gate', async () => {
    const main = () => document.querySelector('.shell-main');
    render(<App />);
    fireEvent.click(button('Settings'));
    await at('pre-briefing-review');
    main().scrollTop = 3000;
    window.HTMLElement.prototype.scrollIntoView = vi.fn(() => (main().scrollTop = 500));
    expect(screen.getByText('The run is waiting for your review.')).toBeInTheDocument();
    fireEvent.click(button('Open Pipeline'));
    expect(button('Continue to briefing →')).toBeInTheDocument();
    expect(main().scrollTop).toBe(500);
    expect(button('Open Pipeline')).toBeNull();
  });

  it('Skip remaining gates also ends an earlier Pause', async () => {
    render(<App />);
    fireEvent.click(button('Pipeline'));
    await at('pre-briefing-review', true);
    fireEvent.click(button('Skip remaining gates this run'));
    expect(store().processing.isPaused).toBe(false);
  });
});
