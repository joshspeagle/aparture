// While the reader types a password, no request may carry the unfinished one:
// the server counts each as a wrong guess and then refuses the right one too.

import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { decodePasswordHeader } from '../../../lib/auth/passwordHeader.js';
import { useAnalyzerStore, initialState } from '../../../stores/analyzerStore.js';
import App from '../../../components/shell/App.jsx';

let sent;
beforeEach(() => {
  window.localStorage.clear();
  useAnalyzerStore.setState(initialState());
  sent = [];
  vi.spyOn(global, 'fetch').mockImplementation(async (_url, init = {}) => {
    const header = init.headers?.['x-aparture-password'];
    if (header) sent.push(decodePasswordHeader(header));
    const { password } = init.body ? JSON.parse(init.body) : {};
    if (password) sent.push(password);
    return { ok: true, status: 200, json: async () => ({ ids: [], entries: [] }) };
  });
});
afterEach(() => vi.restoreAllMocks());

it('a wrong password is not reported as an error of a run after the login', async () => {
  const { container } = render(<App />);
  const answer = global.fetch.getMockImplementation();
  global.fetch.mockImplementationOnce(async () => ({ ok: false, status: 401 }));
  fireEvent.change(container.querySelector('input[type="password"]'), {
    target: { value: 'wrong' },
  });
  fireEvent.click(screen.getByRole('button', { name: /unlock/i }));
  expect(await screen.findByText(/^Invalid password/)).toBeInTheDocument();

  global.fetch.mockImplementation(answer);
  fireEvent.click(screen.getByRole('button', { name: /unlock/i }));
  expect(await screen.findByRole('button', { name: 'Settings' })).toBeInTheDocument();
  expect(screen.queryByText(/The Pipeline page shows/)).not.toBeInTheDocument();
});

it('sends the password once the reader has submitted it', async () => {
  const { container } = render(<App />);
  const input = container.querySelector('input[type="password"]');
  for (const value of ['s', 'se', 'sec', 'secret']) {
    fireEvent.change(input, { target: { value } });
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  expect(sent).toEqual([]);

  fireEvent.click(screen.getByRole('button', { name: /unlock/i }));
  await waitFor(() => expect(useAnalyzerStore.getState().reactContext.seenPapersReady).toBe(true));
  expect(new Set(sent)).toEqual(new Set(['secret']));
});

it('reports a failed login on the login page alone, to screen readers too', async () => {
  const input = () => screen.getByLabelText('Password');
  render(<App />);
  expect(input()).toHaveFocus();
  fetch.mockImplementationOnce(async () => ({ ok: false, status: 401, json: async () => ({}) }));
  fireEvent.change(input(), { target: { value: 'bad' } });
  fireEvent.submit(input());
  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid password');

  fireEvent.change(input(), { target: { value: 'good' } });
  fireEvent.submit(input());
  const nav = await screen.findByRole('navigation', { name: 'Main' });
  expect(useAnalyzerStore.getState().processing.errors).toEqual([]);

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
  const answer = fetch.getMockImplementation();
  fetch.mockImplementation(async (url, init) =>
    String(url).includes('/api/named-models')
      ? { ok: true, status: 200, json: async () => ({ models: ['own-server/qwen3.8:27b'] }) }
      : answer(url, init)
  );
  render(<App />);
  expect(fetch.mock.calls.flat()).not.toContain('/api/named-models');
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'good' } });
  fireEvent.submit(screen.getByLabelText('Password'));
  fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
  const options = await screen.findAllByRole('option', { name: /qwen3\.8:27b \(your server\)/ });
  expect(options.length).toBeGreaterThan(1);
});
