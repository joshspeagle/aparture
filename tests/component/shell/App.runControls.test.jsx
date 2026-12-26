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
    await startWriting();
    writing.resolve(respond({ briefing: { executiveSummary: 'e', themes: [], papers: [] } }));
    await waitFor(() => expect(saved).toBe(1));
    await waitFor(() => expect(store().processing.isRunning).toBe(false));
    expect(button('+ New Briefing')).toBeEnabled();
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
    expect(screen.getByText(/Papers with Deep PDF Analysis/)).toBeInTheDocument();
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

  it('Skip remaining gates also ends an earlier Pause', async () => {
    render(<App />);
    fireEvent.click(button('Pipeline'));
    await at('pre-briefing-review', true);
    fireEvent.click(button('Skip remaining gates this run'));
    expect(store().processing.isPaused).toBe(false);
  });
});
