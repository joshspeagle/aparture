import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DailyView from '../../components/daily/DailyView.jsx';
import { initialState, useAppStore } from '../../stores/appStore.js';

const FINISHED = {
  name: '2026-12-24',
  state: 'finished',
  run: '2026-12-23',
  headline: 'Streams are wider',
  spent: 1.234,
};
const BRIEFING = { run: '2026-12-23', headline: 'Streams are wider', screened: 214, spent: 1.234 };
const PAPERS = [
  { id: '2612.00001', title: 'First', fit: 8, strength: 6, reason: 'Core topic', isChosen: true },
  { id: '2612.00002', title: 'Second', fit: 7, strength: 6, reason: 'Close', isChosen: false },
];
const PODCAST = {
  date: '2026-12-23',
  briefing: { executiveSummary: '', themes: [], papers: [{ arxivId: '2612.00001' }] },
  papers: [],
  profile: '',
  podcastNotes: [],
};

let runs;
let briefings;
let missing;
let edit;
let sent;
let refusal;

beforeEach(() => {
  useAppStore.setState({ password: 'pw' });
  [runs, briefings, missing, edit, sent, refusal] = [[], [], null, null, [], null];
  vi.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    const answer = (body, ok = true) => ({ ok, status: ok ? 200 : 409, json: async () => body });
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      sent.push(body);
      if (refusal) return answer({ error: refusal }, false);
      return answer(
        body.action === 'react' ? { added: 2, notNew: 1, unread: [], edit } : { runs, missing }
      );
    }
    const query = new URL(url, 'http://localhost').searchParams;
    if (query.get('view') === 'choice') return answer({ papers: PAPERS });
    if (query.get('view') === 'page')
      return answer({ html: '<p>The page</p>', file: '/reports/page.html' });
    if (query.get('view') === 'podcast') return answer({ id: query.get('run'), ...PODCAST });
    if (query.get('view') === 'briefings') return answer({ briefings });
    if (query.get('view') === 'runs') return answer({ runs, missing });
    return answer({ episode: null, held: null });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  useAppStore.setState(initialState());
  localStorage.clear();
});

const press = (name) => userEvent.click(screen.getByRole('button', { name }));
const show = async (onOpenView) => {
  render(<DailyView onOpenView={onOpenView} />);
  await waitFor(() => expect(global.fetch).toHaveBeenCalled());
};

const openBriefing = async () => {
  briefings = [BRIEFING];
  await show();
  await userEvent.click(await screen.findByRole('button', { name: 'Streams are wider' }));
  return screen.findByTitle('Briefing of 2026-12-23');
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

  it.each([
    ['profile', 'Open Profile', 'profile'],
    ['profile', 'copy your data in Settings', 'settings'],
    ['categories', 'Open Settings', 'settings'],
  ])('sends a reader without %s through “%s” to %s', async (what, link, page) => {
    missing = what;
    const onOpenView = vi.fn();
    await show(onOpenView);
    await userEvent.click(await screen.findByRole('button', { name: link }));
    expect(onOpenView).toHaveBeenCalledWith(page);
    expect(screen.getByRole('button', { name: 'Start a run' })).toBeDisabled();
  });

  it('lists every briefing with what is known of it, and again when a run finishes', async () => {
    briefings = [{ run: '2026-06-02', headline: 'An old report', screened: null, spent: null }];
    runs = [{ name: '2026-12-24', state: 'running', lines: [] }];
    await show();
    const [old] = await screen.findAllByRole('listitem');
    expect(old).toHaveTextContent(/^An old report2026-06-02$/);
    briefings = [BRIEFING, ...briefings];
    runs = [FINISHED];
    await press('Stop');
    expect(await screen.findByText('2026-12-23, 214 papers screened, $1.23')).toBeVisible();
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

  it('lists the newest briefings, and all of them on request', async () => {
    briefings = Array.from({ length: 9 }, (_, i) => ({ ...BRIEFING, run: `2026-12-1${9 - i}` }));
    await show();
    expect(await screen.findAllByRole('listitem')).toHaveLength(6);
    await press('Show all 9 briefings');
    expect(screen.getAllByRole('listitem')).toHaveLength(9);
  });

  it('brings the progress of a new run into view once it is there', async () => {
    briefings = [BRIEFING];
    const seen = [];
    window.HTMLElement.prototype.scrollIntoView = function () {
      seen.push(this.textContent);
    };
    try {
      await show();
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Start a run' })).toBeEnabled()
      );
      runs = [{ name: '2026-12-24', state: 'running', lines: [] }];
      await press('Start a run');
      await waitFor(() => expect(seen).toHaveLength(1));
      expect(seen[0]).toContain('The run of 2026-12-24 is running.');
      await press('Stop');
      expect(seen).toHaveLength(1);
    } finally {
      delete window.HTMLElement.prototype.scrollIntoView;
    }
  });

  it('says so when a page cannot save reactions here', async () => {
    const frame = await openBriefing();
    vi.useFakeTimers();
    fireEvent.load(frame);
    act(() => vi.advanceTimersByTime(2000));
    vi.useRealTimers();
    expect(screen.getByText(/cannot save your reactions/)).toHaveTextContent('/reports/page.html');
  });

  it('shows a finished page in a closed frame, and saves its reactions', async () => {
    const frame = await openBriefing();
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
        { aparture: 'app', saved: true, done: true, words: 'Saved 2.' },
        '*'
      )
    );
    expect(sent).toEqual([{ password: 'pw', action: 'react', text: 'star 1' }]);
    edit = 'Changed your profile.';
    say({ aparture: 'reactions', text: 'accept the profile edit' });
    await waitFor(() =>
      expect(told).toHaveBeenLastCalledWith(
        { aparture: 'app', saved: true, done: false, words: 'Changed your profile. Saved 2.' },
        '*'
      )
    );
    refusal = 'No such run.';
    say({ aparture: 'reactions', text: 'star 1' });
    await waitFor(() =>
      expect(told).toHaveBeenLastCalledWith(
        { aparture: 'app', saved: false, done: false, words: 'Not saved.' },
        '*'
      )
    );
  });

  it('has its own comment field for a page from an older template, and keeps the text when saving fails', async () => {
    const { contentWindow: source } = await openBriefing();
    const say = (data) => fireEvent(window, new window.MessageEvent('message', { data, source }));
    say({ aparture: 'page', comment: true });
    expect(screen.queryByLabelText('Comment on this briefing')).toBeNull();
    say({ aparture: 'page' });
    const input = screen.getByLabelText('Comment on this briefing');
    refusal = 'No such run.';
    await userEvent.type(input, ' Shorter,  please ');
    await press('Save');
    expect(await screen.findByRole('alert')).toHaveTextContent('No such run.');
    expect(input).toHaveValue(' Shorter,  please ');
    refusal = null;
    await press('Save');
    expect(await screen.findByText('Saved.')).toBeVisible();
    expect(input).toHaveValue('');
    expect(sent.at(-1).text).toBe(
      'My reactions to the aparture briefing of 2026-12-23, run 2026-12-23:\nnote: Shorter, please'
    );
  });

  it('gives the page the theme of the app, and tells it when that changes', async () => {
    briefings = [BRIEFING];
    const { rerender } = render(<DailyView theme="dark" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Streams are wider' }));
    const page = (await screen.findByTitle('Briefing of 2026-12-23')).contentWindow;
    const told = vi.spyOn(page, 'postMessage').mockImplementation(() => {});
    const data = { aparture: 'page' };
    fireEvent(window, new window.MessageEvent('message', { data, source: page }));
    expect(told).toHaveBeenLastCalledWith({ aparture: 'app', state: null, theme: 'dark' }, '*');
    rerender(<DailyView theme="light" />);
    expect(told).toHaveBeenLastCalledWith({ aparture: 'app', theme: 'light' }, '*');
  });

  it('shows the podcast of the briefing, and keeps the page as it was', async () => {
    const frame = await openBriefing();
    await press('Podcast');
    expect(await screen.findByRole('heading', { name: 'Podcast' })).toBeVisible();
    expect(frame).not.toBeVisible();
    expect(frame.style.display).toBe(''); // Without a box, Chrome scrolls the page to its top.
    await press('Podcast');
    expect(screen.queryByRole('heading', { name: 'Podcast' })).toBeNull();
    expect(screen.getByTitle('Briefing of 2026-12-23')).toBe(frame);
    expect(frame).toBeVisible();
    await press('All briefings');
    expect(await screen.findByRole('heading', { name: 'Briefings' })).toBeVisible();
  });
});
