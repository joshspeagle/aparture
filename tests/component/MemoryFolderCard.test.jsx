import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MemoryFolderCard from '../../components/settings/MemoryFolderCard.jsx';
import { BLANK_PROFILE_TEMPLATE } from '../../lib/profile/starterTemplates.js';
import { useAnalyzerStore, initialState } from '../../stores/analyzerStore.js';

const FOLDER = {
  dir: '/work/aparture-memory',
  exists: true,
  profile: 'I study stars.\n',
  runs: 48,
  newestRun: '2026-06-02',
  reactions: 244,
};
const COPIED = {
  profile: 'kept',
  notes: { added: 1, leftOut: 0 },
  reactions: { added: 12, notNew: 9 },
};

let answer; // what the server says to the next request

beforeEach(() => {
  useAnalyzerStore.setState({ password: 'pw' });
  answer = { ok: true, status: 200, body: { folder: FOLDER, copied: COPIED } };
  vi.spyOn(global, 'fetch').mockImplementation(async () => ({
    ...answer,
    json: async () => answer.body,
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
  useAnalyzerStore.setState(initialState());
});

const show = (content = 'I study stars.') =>
  render(
    <MemoryFolderCard
      profile={{ content, notes: [{ scope: 'writing', text: 'Short' }] }}
      feedbackEvents={[{ id: 'e1' }]}
      categories={['astro-ph.SR']}
    />
  );
const copyButton = () => screen.getByRole('button', { name: 'Copy to the folder' });
const sent = () => JSON.parse(global.fetch.mock.lastCall[1].body);

it('describes the folder, and copies what this browser holds', async () => {
  show();
  expect(await screen.findByText(/holds 48 runs, the newest from 2026-06-02/)).toBeVisible();
  expect(screen.queryByRole('checkbox')).toBeNull();
  await userEvent.click(copyButton());
  expect(sent()).toEqual({
    password: 'pw',
    profile: 'I study stars.',
    replaceProfile: false,
    notes: [{ scope: 'writing', text: 'Short' }],
    events: [{ id: 'e1' }],
    categories: ['astro-ph.SR'],
  });
  expect(screen.getByRole('status')).toHaveTextContent(
    'Added 12 reactions and 1 note. 9 other reactions added nothing new.'
  );
});

it('replaces another profile in the folder only when that is ticked', async () => {
  show('I study dust.');
  await userEvent.click(await screen.findByRole('checkbox', { name: /Replace the profile/ }));
  await userEvent.click(copyButton());
  expect(sent().replaceProfile).toBe(true);
  expect(screen.getByRole('checkbox')).not.toBeChecked();
});

it.each(['', BLANK_PROFILE_TEMPLATE])(
  'offers no replacement by an empty profile (%#)',
  async (text) => {
    show(text);
    await screen.findByText(/holds 48 runs/);
    expect(screen.queryByRole('checkbox')).toBeNull();
  }
);

it('shows why the folder cannot be used', async () => {
  answer = { ok: false, status: 409, body: { error: 'Made by another version.' } };
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Made by another version.');
  expect(copyButton()).toBeDisabled();
});
