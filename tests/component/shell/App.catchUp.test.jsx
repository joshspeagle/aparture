// After a long break, Start asks how far back to go before anything is
// fetched. The question runs through App, MainArea and ControlPanel.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import { useAnalyzerStore, initialState } from '../../../stores/analyzerStore.js';

const startProcessing = vi.fn();
vi.mock('../../../lib/analyzer/pipeline.js', () => ({
  createAnalysisPipeline: () => ({
    startProcessing,
    runDryRunTest: vi.fn(),
    runMinimalTest: vi.fn(),
    generateNotebookLM: vi.fn(),
    skipRemainingGates: vi.fn(),
  }),
}));

import App from '../../../components/shell/App.jsx';

async function openWith(coveredThrough) {
  window.localStorage.setItem(
    'aparture-seen-papers-index',
    JSON.stringify({ _migratedAt: 1, _dedupeVersion: 3, _coveredThrough: coveredThrough })
  );
  render(<App />);
  await waitFor(() => expect(useAnalyzerStore.getState().reactContext.seenPapersReady).toBe(true));
  await act(async () => {
    fireEvent.click(screen.getAllByRole('button', { name: /New Briefing/i })[0]);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-23T15:00:00Z'));
  startProcessing.mockClear();
  window.localStorage.clear();
  useAnalyzerStore.setState(initialState());
  useAnalyzerStore.setState({ isAuthenticated: true, password: 'pw' });
  vi.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ ids: [], entries: [] }),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  useAnalyzerStore.setState(initialState());
});

const click = (name) => fireEvent.click(screen.getByRole('button', { name }));

describe('App — starting after a long break', () => {
  it('starts at once when the last briefing is recent', async () => {
    await openWith('2026-12-22');
    expect(startProcessing).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Your last briefing covered/)).toBeNull();
  });

  it('asks first, then covers every announcement', async () => {
    await openWith('2026-12-11');
    expect(startProcessing).not.toHaveBeenCalled();
    expect(screen.getByText(/announced through Dec 11.*about 8 announcements/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Start Analysis/ })).toBeNull();
    click('Cover every announcement');
    expect(startProcessing).toHaveBeenCalledWith(false, false, undefined);
  });

  it('can start with the newest announcement alone', async () => {
    await openWith('2026-12-11');
    click('Newest announcement only');
    expect(startProcessing).toHaveBeenCalledWith(false, false, { latestOnly: true });
    expect(screen.queryByText(/Your last briefing covered/)).toBeNull();
  });

  it('can be put off', async () => {
    await openWith('2026-12-11');
    click('Not now');
    expect(startProcessing).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Start Analysis/ })).toBeInTheDocument();
  });
});
