import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DailyView from '../../components/daily/DailyView.jsx';
import { initialState, useAnalyzerStore } from '../../stores/analyzerStore.js';

const FINISHED = {
  name: '2026-12-24',
  state: 'finished',
  run: '2026-12-23',
  headline: 'Streams are wider',
  spent: 1.234,
};
const PAPERS = [
  { id: '2612.00001', title: 'First', fit: 8, strength: 6, reason: 'Core topic', isChosen: true },
  { id: '2612.00002', title: 'Second', fit: 7, strength: 6, reason: 'Close', isChosen: false },
];

let runs;
let isReady;
let sent;
let refusal;

beforeEach(() => {
  useAnalyzerStore.setState({ password: 'pw' });
  [runs, isReady, sent, refusal] = [[], true, [], null];
  vi.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    const answer = (body, ok = true) => ({ ok, status: ok ? 200 : 409, json: async () => body });
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      sent.push(body);
      if (refusal) return answer({ error: refusal }, false);
      return answer(
        body.action === 'react' ? { added: 2, notNew: 1, unread: [] } : { runs, isReady }
      );
    }
    const query = new URL(url, 'http://localhost').searchParams;
    if (query.get('view') === 'choice') return answer({ papers: PAPERS });
    if (query.get('view') === 'page') return answer({ html: '<p>The page</p>' });
    return answer({ runs, isReady });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  useAnalyzerStore.setState(initialState());
  localStorage.clear();
});

const press = (name) => userEvent.click(screen.getByRole('button', { name }));
const show = async (onOpenSettings) => {
  render(<DailyView onOpenSettings={onOpenSettings} />);
  await waitFor(() => expect(global.fetch).toHaveBeenCalled());
};

describe('DailyView', () => {
  it('starts a run with its limit, and with the choice left to the reader', async () => {
    await show();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Start a run' })).toBeEnabled());
    fireEvent.change(screen.getByLabelText(/Spending limit/), { target: { value: '2.5' } });
    await userEvent.click(screen.getByLabelText(/Let me change the choice/));
    await press('Start a run');
    expect(sent).toEqual([
      { password: 'pw', action: 'start', command: 'choose', limit: 2.5, latestOnly: false },
    ]);
    fireEvent.change(screen.getByLabelText(/Spending limit/), { target: { value: '0' } });
    expect(screen.getByRole('button', { name: 'Start a run' })).toBeDisabled();
  });

  it('sends a reader without a profile in the folder to Settings', async () => {
    isReady = false;
    const onOpenSettings = vi.fn();
    await show(onOpenSettings);
    await userEvent.click(await screen.findByRole('button', { name: 'Memory folder in Settings' }));
    expect(onOpenSettings).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Start a run' })).toBeDisabled();
  });

  it('follows a run and stops it', async () => {
    runs = [FINISHED, { name: '2026-12-22', state: 'running', lines: ['3 of 12 papers read.'] }];
    runs[1].lock = '/runs/2026-12-22/lock';
    await show();
    expect(await screen.findByText('3 of 12 papers read.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Start a run' })).toBeDisabled();
    await press('Stop');
    expect(sent[0]).toMatchObject({ action: 'stop', name: '2026-12-22' });
    expect(screen.queryByText(/2026-12-22.lock/)).toBeNull();
    runs = [{ ...runs[1], state: 'stopping' }];
    expect(await screen.findByText(/2026-12-22.lock/, {}, { timeout: 5000 })).toBeVisible();
  });

  it.each([
    ['chosen', 'choose'],
    ['finished', 'brief'],
  ])('goes on toward %s with %s, and says why the run stopped', async (goal, command) => {
    const lines = ['2612.00001: no notes.'];
    runs = [
      { name: '2026-12-26', state: 'stopped', message: 'No money.', goal, lines, latestOnly: true },
    ];
    refusal = 'The run is still going.';
    await show();
    expect(await screen.findByText(/No money\./)).toBeVisible();
    await press('Go on with this run');
    expect(sent[0]).toMatchObject({
      action: 'start',
      name: '2026-12-26',
      command,
      latestOnly: true,
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('The run is still going.');
  });

  it('lets the reader change which papers are read', async () => {
    runs = [{ name: '2026-12-26', state: 'chosen', lines: [] }];
    await show();
    await userEvent.click(await screen.findByLabelText(/Second/));
    await userEvent.click(screen.getByLabelText(/First/));
    await press('Read 1 and write the briefing');
    expect(sent[0]).toMatchObject({ action: 'read', name: '2026-12-26', ids: ['2612.00002'] });
    await userEvent.click(screen.getByLabelText(/Second/));
    await press('Write the briefing');
    expect(sent[1].ids).toEqual([]);
  });

  it('shows every run that waits for the reader since the last briefing', async () => {
    const run = (name, state) => ({ name, state, goal: 'finished', lines: [] });
    runs = [
      run('2026-12-28', 'empty'),
      run('2026-12-27', 'empty'),
      run('2026-12-26', 'chosen'),
      run('2026-12-25', 'stopped'),
      FINISHED,
      run('2026-12-23', 'stopped'),
    ];
    await show();
    await screen.findByText(/run of 2026-12-28 found no new papers/);
    const names = screen.getAllByText(/The run of/).map((p) => p.textContent.slice(11, 21));
    expect(names).toEqual(['2026-12-28', '2026-12-26', '2026-12-25']);
  });

  it('says so when a page cannot save reactions here', async () => {
    runs = [{ ...FINISHED, file: '/reports/page.html' }];
    await show();
    await userEvent.click(await screen.findByRole('button', { name: 'Streams are wider' }));
    vi.useFakeTimers();
    fireEvent.load(screen.getByTitle('Briefing of 2026-12-23'));
    act(() => vi.advanceTimersByTime(2000));
    vi.useRealTimers();
    expect(screen.getByRole('status')).toHaveTextContent('/reports/page.html');
  });

  it('shows a finished page in a closed frame, and saves its reactions', async () => {
    runs = [FINISHED];
    await show();
    await userEvent.click(await screen.findByRole('button', { name: 'Streams are wider' }));
    const frame = await screen.findByTitle('Briefing of 2026-12-23');
    expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin');
    const page = frame.contentWindow;
    const told = vi.spyOn(page, 'postMessage').mockImplementation(() => {});
    const say = (data, source = page) =>
      fireEvent(window, new window.MessageEvent('message', { data, source }));

    const state = { '2612.00001': { star: '' } };
    say({ aparture: 'state', state });
    say({ aparture: 'page' });
    expect(told).toHaveBeenLastCalledWith({ aparture: 'app', state }, '*');
    // The same page in another tab.
    const other = { ...state, '2612.00002': { skip: '' } };
    localStorage.setItem('aparture-page-2026-12-23', JSON.stringify(other));
    fireEvent(window, new window.StorageEvent('storage', { key: 'aparture-page-2026-12-23' }));
    expect(told).toHaveBeenLastCalledWith({ aparture: 'app', state: other }, '*');
    say({ aparture: 'reactions', text: 'forged' }, window);
    say({ aparture: 'reactions', text: 'star 1' });
    await waitFor(() =>
      expect(told).toHaveBeenLastCalledWith(
        { aparture: 'app', saved: true, words: 'Saved 2.' },
        '*'
      )
    );
    expect(sent).toEqual([{ password: 'pw', action: 'react', text: 'star 1' }]);
    refusal = 'No such run.';
    say({ aparture: 'reactions', text: 'star 1' });
    await waitFor(() =>
      expect(told).toHaveBeenLastCalledWith(
        { aparture: 'app', saved: false, words: 'Not saved.' },
        '*'
      )
    );
  });
});
