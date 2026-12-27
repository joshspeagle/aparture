import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import CategoriesPicker from '../../components/settings/CategoriesPicker.jsx';
import SetupCheck from '../../components/settings/SetupCheck.jsx';
import DailyPage from '../../components/daily/DailyPage.jsx';
import ViewErrorBoundary from '../../components/shell/ViewErrorBoundary.jsx';
import App from '../../components/shell/App.jsx';
import EpisodePlayer from '../../components/podcast/EpisodePlayer.jsx';
import { useSession } from '../../hooks/useSession.js';
import { useTheme } from '../../hooks/useTheme.js';
import { readOldBrowserData } from '../../lib/oldBrowserData.js';
import { initialState, useAppStore } from '../../stores/appStore.js';

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  useAppStore.setState(initialState());
});

afterEach(() => {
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

  it('validates stored theme values and applies saved dark theme on load before login', async () => {
    window.localStorage.setItem('aparture-theme', 'invalid-theme');
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('auto');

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

  it('closes CategoriesPicker on Escape, restores focus, sets aria-expanded, and uses button type', () => {
    render(<CategoriesPicker value={['stat.ME']} onChange={() => {}} />);
    const toggle = screen.getByRole('button', { name: /add categories/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    toggle.focus();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    for (const button of screen.getAllByRole('button')) {
      expect(button.getAttribute('type')).toBe('button');
    }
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
    vi.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ results: [{ model: 'gemini-helium', ok: true, message: 'OK' }] }),
    });
    const { rerender } = render(<SetupCheck models={{ grading: 'gemini-helium', reading: '' }} />);
    fireEvent.click(screen.getByRole('button', { name: /check the keys/i }));
    await screen.findByText(/OK/);
    rerender(<SetupCheck models={{ grading: 'gpt-6.2-sol' }} />);
    await waitFor(() => expect(screen.queryByText(/OK/)).toBeNull());
  });

  it('treats saved old-browser notes alone as non-empty', () => {
    window.localStorage.setItem(
      'aparture-profile',
      JSON.stringify({ content: '', notes: [{ id: '1', text: 'remember me' }] })
    );
    expect(readOldBrowserData()?.notes).toHaveLength(1);
  });

  it('ignores non-object frame state messages and locks Comment while saving', async () => {
    let resolveAct;
    const actFn = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveAct = resolve;
        })
    );
    const view = vi.fn(async () => ({ html: '<html></html>' }));
    render(<DailyPage run="2026-12-24" view={view} act={actFn} error={null} onBack={() => {}} />);
    const frame = await screen.findByTitle('Briefing of 2026-12-24');
    fireEvent(
      window,
      new window.MessageEvent('message', {
        source: frame.contentWindow,
        data: { aparture: 'state', state: null },
      })
    );
    const input = screen.getByLabelText('Comment on this briefing');
    fireEvent.change(input, { target: { value: 'Good day' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.submit(input.closest('form'));
    expect(actFn).toHaveBeenCalledTimes(1);
    await act(async () => resolveAct({ added: 1, notNew: 0, unread: [] }));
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
      expect(buttons[0]).not.toBeDisabled();
      fireEvent.click(buttons[0]);
      expect(window.HTMLMediaElement.prototype.play).toHaveBeenCalled();
    } finally {
      URL.createObjectURL = origCreate;
      URL.revokeObjectURL = origRevoke;
    }
  });
});
