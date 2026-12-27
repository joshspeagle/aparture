// While the reader types a password, no request may carry the unfinished one:
// the server counts each as a wrong guess and then refuses the right one too.

import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { decodePasswordHeader } from '../../../lib/auth/passwordHeader.js';
import { useAppStore, initialState } from '../../../stores/appStore.js';
import App from '../../../components/shell/App.jsx';

const ANSWERS = {
  '/api/named-models': { models: ['own-server/qwen3.8:27b'] },
  '/api/daily?view=runs': { runs: [], missing: null },
  '/api/daily?view=briefings': { briefings: [] },
  '/api/memory': {
    memory: {
      dir: '/work/memory',
      exists: true,
      settings: { categories: ['stat.ME'], fullReads: 12, models: {} },
      defaults: {},
      profile: 'I study stars.',
      learned: '',
      history: [],
      runs: 0,
      newestRun: null,
      reactions: 0,
      pastBriefings: 0,
    },
  },
};

let sent;
beforeEach(() => {
  window.localStorage.clear();
  useAppStore.setState(initialState());
  sent = [];
  vi.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
    const password = decodePasswordHeader(init.headers['x-aparture-password']);
    sent.push(password);
    if (password !== 'secret') {
      return { ok: false, status: 401, json: async () => ({ error: 'Invalid password' }) };
    }
    return { ok: true, status: 200, json: async () => ANSWERS[url] };
  });
});
afterEach(() => vi.restoreAllMocks());

const input = () => screen.getByLabelText('Password');
const submit = (value) => {
  fireEvent.change(input(), { target: { value } });
  fireEvent.submit(input());
};
const menu = () => screen.findByRole('navigation', { name: 'Main' });

it('sends the password once the reader has submitted it', async () => {
  render(<App />);
  await screen.findByLabelText('Password');
  for (const value of ['s', 'se', 'sec', 'secret']) {
    fireEvent.change(input(), { target: { value } });
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  expect(sent).toEqual([]);

  fireEvent.click(screen.getByRole('button', { name: /unlock/i }));
  await menu();
  expect(new Set(sent)).toEqual(new Set(['secret']));
  expect(window.localStorage.getItem('aparture-password')).toBe('secret');
});

it('lets the reader in when the storage of the browser is full', async () => {
  vi.spyOn(window.Storage.prototype, 'setItem').mockImplementation(() => {
    throw new window.DOMException('full', 'QuotaExceededError');
  });
  render(<App />);
  await screen.findByLabelText('Password');
  submit('secret');
  expect(await menu()).toBeInTheDocument();
});

it('reports a failed login on the login page alone, to screen readers too', async () => {
  render(<App />);
  await screen.findByLabelText('Password');
  expect(input()).toHaveFocus();
  submit('bad');
  expect(await screen.findByRole('alert')).toHaveTextContent(/^Invalid password/);
  expect(window.localStorage.getItem('aparture-password')).toBeNull();
  fetch.mockImplementationOnce(async () => ({ ok: false, status: 500, json: async () => ({}) }));
  submit('secret');
  expect(await screen.findByText(/could not be checked: HTTP 500/)).toBeInTheDocument();

  submit('secret');
  const nav = await menu();
  expect(screen.queryByRole('alert')).toBeNull();

  // The shell names its regions and says which page and theme are on.
  expect(screen.getByRole('main')).toBeInTheDocument();
  const settings = within(nav).getByRole('button', { name: 'Settings' });
  fireEvent.click(settings);
  expect(settings).toHaveAttribute('aria-current', 'page');
  const dark = screen.getByRole('button', { name: 'Dark mode' });
  expect(dark).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(dark);
  expect(dark).toHaveAttribute('aria-pressed', 'true');
});

it('offers the models named in .env.local after the login', async () => {
  render(<App />);
  await screen.findByLabelText('Password');
  expect(fetch).not.toHaveBeenCalled();
  submit('secret');
  fireEvent.click(within(await menu()).getByRole('button', { name: 'Settings' }));
  const options = await screen.findAllByRole('option', { name: /qwen3\.8:27b \(your server\)/ });
  expect(options.length).toBeGreaterThan(1);
});

it('takes over the password that an older version saved, until the reader logs out', async () => {
  const old = { password: 'secret', config: { selectedCategories: ['stat.ME'] } };
  window.localStorage.setItem('arxivAnalyzerState', JSON.stringify(old));
  window.localStorage.setItem('aparture-arxiv-cache', '{}');
  render(<App />);
  const nav = await menu();
  expect(JSON.parse(window.localStorage.getItem('arxivAnalyzerState'))).toEqual({
    config: old.config,
  });
  expect(window.localStorage.getItem('aparture-arxiv-cache')).toBeNull();

  fireEvent.click(within(nav).getByRole('button', { name: 'Settings' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Log out' }));
  expect(input()).toHaveValue('');
  expect(window.localStorage.getItem('aparture-password')).toBeNull();
});

it('asks again when a saved password is no longer right', async () => {
  window.localStorage.setItem('aparture-password', 'earlier');
  render(<App />);
  expect(await screen.findByLabelText('Password')).toHaveValue('');
  expect(sent).toEqual(['earlier']);
});
