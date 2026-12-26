import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ProfileView from '../../components/profile/ProfileView.jsx';
import { localDateStr } from '../../lib/dates.js';
import { STARTER_TEMPLATES } from '../../lib/profile/starterTemplates.js';
import { initialState, useAppStore } from '../../stores/appStore.js';
import { serveMemory } from '../helpers/memoryRoute.js';

let folder;
beforeEach(() => {
  folder = serveMemory();
  useAppStore.setState({ ...initialState(), password: 'pw' });
});
afterEach(() => {
  cleanup();
  folder.close();
  window.localStorage.clear();
});

const makeFolder = (profile = 'I study stars.\n') => {
  folder.write('memory/config.json', { format: 1, categories: ['stat.ME'], fullReads: 12 });
  folder.write('memory/profile.md', profile);
};
const profile = () => screen.findByLabelText('Your profile');
const press = (name) => userEvent.click(screen.getByRole('button', { name }));
const replaceText = async (box, text) => {
  await userEvent.clear(box);
  await userEvent.type(box, text);
};
// The profile has the first of the two Save buttons, and the rules the second.
const save = (n) => userEvent.click(screen.getAllByRole('button', { name: 'Save' })[n]);

it('starts a new reader from an example, with the categories of its field', async () => {
  const [example] = STARTER_TEMPLATES;
  render(<ProfileView />);
  expect(await profile()).toHaveValue('');
  await userEvent.click(screen.getAllByRole('button', { name: 'Use this one' })[0]);
  expect(await profile()).toHaveValue(example.profileText);
  expect(screen.getByText(/Saving also sets your arXiv categories/)).toHaveTextContent(
    example.categories.join(', ')
  );
  await save(0);
  expect(await screen.findByText('Saved.')).toBeVisible();
  expect(folder.read('memory/profile.md')).toBe(`${example.profileText.trim()}\n`);
  expect(JSON.parse(folder.read('memory/config.json')).categories).toEqual(example.categories);
  expect(screen.queryByRole('button', { name: 'Use this one' })).toBeNull();
});

it('keeps what is typed while the reader is away, and saves nothing over a newer file', async () => {
  makeFolder();
  render(<ProfileView />);
  await replaceText(await profile(), 'I study dust.');
  cleanup();
  folder.write('memory/profile.md', 'I study gas.\n');

  render(<ProfileView />);
  expect(await profile()).toHaveValue('I study dust.');
  await save(0);
  expect(await screen.findByRole('alert')).toHaveTextContent('has changed since you opened it');
  expect(folder.read('memory/profile.md')).toBe('I study gas.\n');
  expect(await profile()).toHaveValue('I study dust.');

  await press('Undo changes');
  expect(await profile()).toHaveValue('I study gas.\n');
});

it('brings back an earlier profile from the folder or from this browser', async () => {
  makeFolder();
  const named = { Talks: { content: 'I give talks.' }, Unused: { content: ' ' } };
  const createdAt = new Date(2026, 5, 2, 12).getTime();
  const revisions = [{ content: 'I gave talks.', createdAt, profileName: 'Talks' }];
  window.localStorage.setItem('aparture-profiles', JSON.stringify(named));
  window.localStorage.setItem('aparture-profile', JSON.stringify({ content: '', revisions }));
  render(<ProfileView />);
  await replaceText(await profile(), 'I study dust.');
  await save(0);
  await screen.findByText('Saved.');
  const menu = screen.getByLabelText('Earlier profiles');
  expect([...menu.options].map((option) => option.textContent)).toEqual([
    'Choose one',
    `Until ${localDateStr()}`,
    '“Talks” in this browser',
    '“Talks” until 2026-06-02 in this browser',
  ]);
  for (const [n, text] of [
    [2, 'I give talks.'],
    [1, 'I study stars.\n'],
  ]) {
    await userEvent.selectOptions(menu, menu.options[n]);
    await press('Put it into the editor');
    expect(await screen.findByDisplayValue(text.trim())).toBe(await profile());
  }
  // What the reader typed is not replaced.
  await userEvent.type(await profile(), 'And gas.');
  expect(screen.getByRole('button', { name: 'Put it into the editor' })).toBeDisabled();
  // Nothing is saved before the reader says so.
  expect(folder.read('memory/profile.md')).toBe('I study dust.\n');
});

it('saves the rules apart from the profile', async () => {
  makeFolder();
  render(<ProfileView />);
  const rules = await screen.findByLabelText('Your rules');
  expect(rules.value).toMatch(/^## Selection\n\n## Writing\n\n## Podcast\n$/);
  await replaceText(rules, '## Selection{Enter}- No surveys');
  await save(1);
  expect(await screen.findByText('Saved.')).toBeVisible();
  expect(folder.read('memory/learned.md')).toBe('## Selection\n- No surveys\n');
  expect(folder.read('memory/profile.md')).toBe('I study stars.\n');
});

it('shows why the folder cannot be used', async () => {
  folder.write('memory/config.json', '{"format": 7}');
  render(<ProfileView />);
  expect(await screen.findByRole('alert')).toHaveTextContent('another version of Aparture');
});
