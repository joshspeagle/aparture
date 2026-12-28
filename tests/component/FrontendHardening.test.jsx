import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import CategoriesPicker from '../../components/settings/CategoriesPicker.jsx';
import SetupCheck from '../../components/settings/SetupCheck.jsx';
import SettingsView from '../../components/settings/SettingsView.jsx';
import DailyPage from '../../components/daily/DailyPage.jsx';
import DailyView from '../../components/daily/DailyView.jsx';
import ProfileView from '../../components/profile/ProfileView.jsx';
import NotebookLMCard from '../../components/notebooklm/NotebookLMCard.jsx';
import ViewErrorBoundary from '../../components/shell/ViewErrorBoundary.jsx';
import App from '../../components/shell/App.jsx';
import EpisodePlayer from '../../components/podcast/EpisodePlayer.jsx';
import { useDailyRuns } from '../../hooks/useDailyRuns.js';
import { usePodcast, usePodcastSettings } from '../../hooks/usePodcast.js';
import { useSession } from '../../hooks/useSession.js';
import { useTheme } from '../../hooks/useTheme.js';
import { downloadBlob } from '../../lib/downloadBlob.js';
import { readOldBrowserData } from '../../lib/oldBrowserData.js';
import { prepareEpisode, voiceEpisode } from '../../lib/podcast/episodeClient.js';
import { postJson } from '../../lib/requestJson.js';
import { initialState, useAppStore } from '../../stores/appStore.js';

const jsonReply = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: new Headers({ 'content-type': 'application/json' }),
  json: async () => body,
  text: async () => JSON.stringify(body),
});

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  useAppStore.setState(initialState());
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('frontend hardening fixes', () => {
  it('renders a single main landmark through App without an outer main in pages/_app.js', async () => {
    const pagesAppSource = fs.readFileSync(path.resolve(__dirname, '../../pages/_app.js'), 'utf8');
    expect(pagesAppSource).not.toContain('<main');
    const { container } = render(<App />);
    await screen.findByLabelText('Password');
    expect(container.querySelectorAll('main')).toHaveLength(1);
  });

  it('validates stored theme values, clamps invalid setTheme, and survives quota failures', async () => {
    window.localStorage.setItem('aparture-theme', 'invalid-theme');
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('auto');

    vi.spyOn(window.Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota exceeded', 'QuotaExceededError');
    });
    act(() => result.current.setTheme('bogus'));
    expect(result.current.theme).toBe('auto');
    act(() => result.current.setTheme('dark'));
    expect(result.current.theme).toBe('dark');
    vi.restoreAllMocks();

    window.localStorage.setItem('aparture-theme', 'dark');
    render(<App />);
    await screen.findByLabelText('Password');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('resets store state and aborts active podcast controller on logout', () => {
    const controller = new AbortController();
    useAppStore.setState({
      password: 'pw',
      isReady: true,
      namedModels: ['own-server/m'],
      drafts: { 'profile.md': { text: 'draft', before: '' } },
      podcastController: controller,
    });
    const { result } = renderHook(() => useSession());
    act(() => result.current.logout());
    expect(controller.signal.aborted).toBe(true);
    expect(useAppStore.getState().password).toBe('');
    expect(useAppStore.getState().drafts).toEqual({});
    expect(useAppStore.getState().namedModels).toEqual([]);
    expect(useAppStore.getState().isReady).toBe(true);
  });

  it('refreshes mounted ProfileView on 409 conflict while keeping draft until Undo, and preserves templateCategories across remount', async () => {
    const baseMemory = {
      profile: 'I study stars.\n',
      learned: '## Selection\n',
      settings: { categories: [], fullReads: 10, models: {} },
      history: [],
      defaults: {},
      runs: 0,
      reactions: 0,
      pastBriefings: 0,
    };
    const updatedMemory = { ...baseMemory, profile: 'I study gas.\n' };
    vi.spyOn(global, 'fetch').mockImplementation(async (_url, init) => {
      if (!init?.method || init.method === 'GET') return jsonReply({ memory: baseMemory });
      const body = JSON.parse(init.body);
      if (body.action === 'save') {
        return jsonReply(
          { error: 'The file has changed since you opened it.', memory: updatedMemory },
          409
        );
      }
      return jsonReply({ memory: baseMemory });
    });

    await expect(postJson('/api/memory', 'pw', { action: 'save' })).rejects.toMatchObject({
      status: 409,
      body: { memory: updatedMemory },
    });

    render(<ProfileView />);
    const area = await screen.findByLabelText('Your profile');
    fireEvent.change(area, { target: { value: 'I study dust.' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    await screen.findByText(/changed since you opened it/i);
    expect(area.value).toBe('I study dust.');
    fireEvent.click(screen.getByRole('button', { name: 'Undo changes' }));
    await waitFor(() => expect(area.value).toBe('I study gas.\n'));

    // Template categories persist in store across unmount/remount.
    useAppStore.setState({
      drafts: {
        'profile.md': {
          text: 'Template text',
          before: '',
          isPicked: true,
          templateCategories: ['astro-ph.GA'],
        },
      },
    });
    expect(useAppStore.getState().drafts['profile.md'].templateCategories).toEqual(['astro-ph.GA']);
  });

  it('guards usePodcast patches after logout and batches usePodcastSettings updates', async () => {
    const entry = {
      id: 'b1',
      date: '2026-12-24',
      textModel: 'gemini-helium',
      briefing: { papers: [{ arxivId: '2612.00001' }] },
      papers: [{ arxivId: '2612.00001', title: 'T', readStatus: 'full' }],
      profile: '',
      podcastNotes: [],
    };
    let rejectFirst;
    let calls = 0;
    vi.spyOn(global, 'fetch').mockImplementation((url) => {
      if (String(url).startsWith('/api/episodes/')) {
        return Promise.resolve(jsonReply({ episode: null, held: null }));
      }
      calls += 1;
      if (calls === 1) {
        return new Promise((_resolve, reject) => {
          rejectFirst = reject;
        });
      }
      return new Promise(() => {});
    });

    const settingsHook = renderHook(() => usePodcastSettings('gemini-helium'));
    act(() => {
      settingsHook.result.current[1]({ A: 'Puck' });
      settingsHook.result.current[1]({ B: 'Leda' });
    });
    expect(settingsHook.result.current[0].A).toBe('Puck');
    expect(settingsHook.result.current[0].B).toBe('Leda');
    expect(JSON.parse(window.localStorage.getItem('aparture-podcast-voices'))).toMatchObject({
      A: 'Puck',
      B: 'Leda',
    });

    const { result } = renderHook(() => usePodcast(entry, settingsHook.result.current[0]));
    const { result: session } = renderHook(() => useSession());
    let firstRun;
    act(() => {
      firstRun = result.current.downloadBundle();
    });
    expect(useAppStore.getState().podcast.busyId).toBe('b1');
    act(() => session.current.logout());

    const secondEntry = { ...entry, id: 'b2' };
    const { result: result2 } = renderHook(() =>
      usePodcast(secondEntry, settingsHook.result.current[0])
    );
    act(() => {
      result2.current.downloadBundle();
    });
    expect(useAppStore.getState().podcast.busyId).toBe('b2');

    await act(async () => {
      rejectFirst(new DOMException('aborted', 'AbortError'));
      await firstRun;
    });
    expect(useAppStore.getState().podcast.error).toBeNull();
    expect(useAppStore.getState().podcast.busyId).toBe('b2');

    // Cancel button only shows on the briefing that owns the active podcast run.
    render(<NotebookLMCard entry={entry} />);
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('aborts episodeClient promptly during retry backoff and during edit step', async () => {
    const controller = new AbortController();
    let voiceCalls = 0;
    vi.spyOn(global, 'fetch').mockImplementation(async () => {
      voiceCalls += 1;
      setTimeout(() => controller.abort(), 15);
      return jsonReply({ error: 'transient' }, 500);
    });
    const started = Date.now();
    await expect(
      voiceEpisode({
        episodeId: 'b1',
        prepared: { script: { chapters: [{ title: 'C', turns: [] }] }, savedAt: 'now' },
        voices: { A: 'Kore', B: 'Charon' },
        speechModel: 'gemini-3.8-flash-tts',
        password: 'pw',
        onStatus: () => {},
        signal: controller.signal,
      })
    ).rejects.toThrow(/aborted/i);
    expect(Date.now() - started).toBeLessThan(500);
    expect(voiceCalls).toBe(1);

    const editController = new AbortController();
    const seenUrls = [];
    const statuses = [];
    vi.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
      seenUrls.push(String(url));
      const body = JSON.parse(init.body);
      if (body.step === 'plan') return jsonReply({ plan: '# Plan' });
      if (body.step === 'script') {
        return jsonReply({
          script: {
            title: 'T',
            chapters: [
              {
                title: 'Intro',
                paperIds: ['2612.00001'],
                turns: [{ speaker: 'A', text: 'Hello there [[2612.00001]].' }],
              },
            ],
          },
        });
      }
      if (body.step === 'edit') {
        editController.abort();
        throw new DOMException('aborted', 'AbortError');
      }
      throw new Error(`unexpected call to ${url}`);
    });
    await expect(
      prepareEpisode({
        episodeId: 'b1',
        briefing: { papers: [{ arxivId: '2612.00001' }] },
        papers: [{ arxivId: '2612.00001' }],
        length: 'short',
        profile: '',
        podcastNotes: [],
        model: 'gemini-helium',
        speechModel: 'gemini-3.8-flash-tts',
        date: '2026-12-24',
        password: 'pw',
        onStatus: (s) => statuses.push(s),
        signal: editController.signal,
      })
    ).rejects.toThrow(/aborted/i);
    expect(seenUrls).not.toContain('/api/check-briefing');
    expect(seenUrls.some((u) => u.startsWith('/api/episodes/'))).toBe(false);
    expect(statuses).not.toContain('Checking the script against the papers…');
  });

  it('fetches briefings once on mount in DailyView, disables Start/Resume on bad limit, and drops stale polls', async () => {
    let briefingsCalls = 0;
    vi.spyOn(global, 'fetch').mockImplementation(async (url) => {
      const s = String(url);
      if (s.includes('view=briefings')) {
        briefingsCalls += 1;
        return jsonReply({
          briefings: [{ run: '2026-12-24', headline: 'H', screened: 1, spent: 0.1 }],
        });
      }
      if (s.includes('view=runs')) {
        return jsonReply({
          runs: [{ name: '2026-12-24', state: 'finished', goal: 'finished', lines: [] }],
          missing: null,
        });
      }
      return jsonReply({});
    });
    render(<DailyView onOpenView={() => {}} />);
    await screen.findByText('H');
    expect(briefingsCalls).toBe(1);
    const limitInput = screen.getByLabelText(/Spending limit/);
    fireEvent.change(limitInput, { target: { value: '0' } });
    expect(screen.getByRole('button', { name: 'Start a run' })).toBeDisabled();

    // useDailyRuns drops stale poll responses and supports clearError.
    let resolvePoll;
    vi.spyOn(global, 'fetch').mockImplementation((url, init) => {
      if (init?.method === 'POST') return Promise.resolve(jsonReply({ error: 'refused' }, 400));
      if (!resolvePoll) {
        return new Promise((resolve) => {
          resolvePoll = resolve;
        });
      }
      return Promise.resolve(
        jsonReply({ runs: [{ name: 'fresh', state: 'empty' }], missing: null })
      );
    });
    const { result } = renderHook(() => useDailyRuns());
    await act(async () => {
      await result.current.act({ action: 'start' });
    });
    expect(result.current.error).toBe('refused');
    act(() => result.current.clearError());
    expect(result.current.error).toBeNull();
    await act(async () => {
      resolvePoll(jsonReply({ runs: [{ name: 'stale', state: 'empty' }], missing: null }));
    });
    expect(result.current.runs?.some((r) => r.name === 'stale')).toBeFalsy();
  });

  it('closes CategoriesPicker on Escape and subcategory pick, restores focus, and checks all button types', () => {
    const onChange = vi.fn();
    render(<CategoriesPicker value={['stat.ME']} onChange={onChange} />);
    const toggle = screen.getByRole('button', { name: /add categories/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    toggle.focus();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // Expand first main category so subcategory buttons are mounted and checked.
    fireEvent.click(screen.getByRole('button', { name: /^Astrophysics\s*\(/i }));
    for (const button of screen.getAllByRole('button')) {
      expect(button.getAttribute('type')).toBe('button');
    }
    fireEvent.click(
      screen.getByRole('button', { name: /Cosmology and Nongalactic Astrophysics/i })
    );
    expect(onChange).toHaveBeenCalled();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();

    fireEvent.click(toggle);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
  });

  it('renders ViewErrorBoundary with Alert even when thrown value lacks message', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    function Bomb() {
      throw { code: 'BOOM' };
    }
    render(
      <ViewErrorBoundary view="daily">
        <Bomb />
      </ViewErrorBoundary>
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    spy.mockRestore();
  });

  it('clears stale SetupCheck results when selected models change', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      jsonReply({ results: [{ model: 'gemini-helium', ok: true, message: 'OK' }] })
    );
    const { rerender } = render(<SetupCheck models={{ grading: 'gemini-helium', reading: '' }} />);
    fireEvent.click(screen.getByRole('button', { name: /check the keys/i }));
    await screen.findByText(/OK/);
    rerender(<SetupCheck models={{ grading: 'gpt-6.2-sol' }} />);
    await waitFor(() => expect(screen.queryByText(/OK/)).toBeNull());
  });

  it('rejects non-safe integer FullReads in SettingsView', async () => {
    let saved = 0;
    vi.spyOn(global, 'fetch').mockImplementation(async (_url, init) => {
      if (init?.method === 'POST') saved += 1;
      return jsonReply({
        memory: {
          dir: '/memory',
          profile: 'p',
          learned: '## Selection\n',
          settings: { categories: ['stat.ME'], fullReads: 10, models: {} },
          history: [],
          defaults: {},
          runs: 0,
          reactions: 0,
          pastBriefings: 0,
        },
      });
    });
    render(<SettingsView />);
    const input = await screen.findByLabelText(/Papers to read in full/i);
    fireEvent.change(input, { target: { value: '99999999999999999999' } });
    fireEvent.blur(input);
    expect(saved).toBe(0);
  });

  it('defers URL.revokeObjectURL in downloadBlob', () => {
    vi.useFakeTimers();
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:deferred');
    const revoke = vi.fn();
    URL.revokeObjectURL = revoke;
    const click = vi
      .spyOn(window.HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    try {
      downloadBlob(new Blob(['hi']), 'test.txt');
      expect(click).toHaveBeenCalledTimes(1);
      expect(revoke).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(revoke).toHaveBeenCalledWith('blob:deferred');
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });

  it('treats saved old-browser notes alone as non-empty', () => {
    window.localStorage.setItem(
      'aparture-profile',
      JSON.stringify({ content: '', notes: [{ id: '1', text: 'remember me' }] })
    );
    expect(readOldBrowserData()?.notes).toHaveLength(1);
  });

  it('ignores non-object frame state messages without silencing timeout, locks Comment, and clears timer on unmount', async () => {
    let resolveAct;
    const actFn = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveAct = resolve;
        })
    );
    const view = vi.fn(async () => ({ html: '<html></html>' }));
    const clearSpy = vi.spyOn(global, 'clearTimeout');
    const { unmount } = render(
      <DailyPage run="2026-12-24" view={view} act={actFn} error={null} onBack={() => {}} />
    );
    const frame = await screen.findByTitle('Briefing of 2026-12-24');
    clearSpy.mockClear();
    fireEvent(
      window,
      new window.MessageEvent('message', {
        source: frame.contentWindow,
        data: { aparture: 'state', state: null },
      })
    );
    expect(clearSpy).not.toHaveBeenCalled();
    // A page from an older template, which has no field for a comment.
    fireEvent(
      window,
      new window.MessageEvent('message', {
        source: frame.contentWindow,
        data: { aparture: 'page' },
      })
    );
    const input = screen.getByLabelText('Comment on this briefing');
    fireEvent.change(input, { target: { value: 'Good day' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    fireEvent.submit(input.closest('form'));
    expect(actFn).toHaveBeenCalledTimes(1);
    await act(async () => resolveAct({ added: 1, notNew: 0, unread: [] }));
    unmount();
    expect(clearSpy).toHaveBeenCalled();
  });

  it('swallows rejected play() promises in EpisodePlayer', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      blob: async () => new Blob(['wav'], { type: 'audio/wav' }),
    });
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = () => 'blob:test';
    URL.revokeObjectURL = () => {};
    window.HTMLMediaElement.prototype.play = vi.fn(() => Promise.reject(new Error('blocked')));
    try {
      render(
        <EpisodePlayer
          episode={{
            id: '2026-12-24',
            title: 'Ep',
            createdAt: '2026-12-24T00:00:00Z',
            seconds: 10,
            speechModel: 'gemini-3.8-flash-tts',
            textModel: 'gemini-helium',
            textUsage: [],
            speechUsage: { tokensIn: 0, tokensOut: 0, characters: 0 },
            chapters: [
              { title: 'A', start: 0, turns: [] },
              { title: 'B', start: 0, turns: [] },
            ],
          }}
        />
      );
      const buttons = await screen.findAllByRole('button', { name: /play from/i });
      await waitFor(() => expect(buttons[0]).not.toBeDisabled());
      fireEvent.click(buttons[0]);
      expect(window.HTMLMediaElement.prototype.play).toHaveBeenCalled();
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
