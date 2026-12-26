// While the reader types a password, no request may carry the unfinished one:
// the server counts each as a wrong guess and then refuses the right one too.

import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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
