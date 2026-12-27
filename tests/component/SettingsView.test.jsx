import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SettingsView from '../../components/settings/SettingsView.jsx';
import { BLANK_PROFILE_TEMPLATE } from '../../lib/profile/starterTemplates.js';
import { savePlace, savedPlace } from '../../lib/memory/folder.js';
import { initialState, useAppStore } from '../../stores/appStore.js';
import { serveMemory } from '../helpers/memoryRoute.js';

let folder;
let checked;
beforeEach(() => {
  checked = [];
  folder = serveMemory((url, { slots }) => {
    checked.push({ url, slots });
    return { results: slots.map(({ model }) => ({ model, ok: false, message: 'Key refused.' })) };
  });
  useAppStore.setState({ ...initialState(), password: 'pw' });
});
afterEach(() => {
  cleanup();
  folder.close();
  window.localStorage.clear();
});

const makeFolder = (config) => {
  const categories = ['stat.ME', 'stat.CO'];
  folder.write('memory/config.json', { format: 1, categories, fullReads: 12, ...config });
  folder.write('memory/profile.md', 'I study stars.\n');
};
const settings = () => JSON.parse(folder.read('memory/config.json'));
const show = async () => {
  render(<SettingsView onLogout={() => {}} />);
  await screen.findByRole('heading', { name: 'Papers' });
};

describe('settings', () => {
  it('names the folder for the skill, also when .env.local sets it for the app', async () => {
    makeFolder();
    await show();
    expect(screen.getByLabelText('Place of the folder')).toBeDisabled();
    const button = screen.getByRole('button', { name: 'Use this folder in the app and the skill' });
    await userEvent.click(button);
    await waitFor(() => expect(savedPlace()).toBe(folder.file('memory')));
    await waitFor(() => expect(button).toBeDisabled());
  });

  it('lets the reader name another folder when this one cannot be used', async () => {
    makeFolder();
    const dir = folder.file('memory');
    vi.stubEnv('APARTURE_MEMORY_DIR', '');
    await savePlace(dir);
    folder.write('memory/config.json', { format: 2 });
    render(<SettingsView onLogout={() => {}} />);
    expect(await screen.findByText(/another version of Aparture/)).toBeInTheDocument();
    folder.write('new/config.json', { format: 1, categories: ['stat.ME'], fullReads: 12 });
    await userEvent.type(screen.getByLabelText('Place of the folder'), folder.file('new'));
    await userEvent.click(
      screen.getByRole('button', { name: 'Use this folder in the app and the skill' })
    );
    await screen.findByRole('heading', { name: 'Papers' });
    expect(savedPlace()).toBe(folder.file('new'));
  });

  it('shows why another folder was refused', async () => {
    makeFolder();
    const dir = folder.file('memory');
    await savePlace(dir);
    vi.stubEnv('APARTURE_MEMORY_DIR', '');
    await show();
    const place = screen.getByLabelText('Place of the folder');
    expect(place).toHaveValue(dir);
    await userEvent.clear(place);
    await userEvent.type(place, '/no/such/folder');
    await userEvent.click(
      screen.getByRole('button', { name: 'Use this folder in the app and the skill' })
    );
    expect(await screen.findByText(/There is no memory folder at/)).toBeInTheDocument();
    expect(savedPlace()).toBe(dir);
  });

  it('saves each change at once, and keeps the settings that it does not know', async () => {
    vi.stubEnv('GOOGLE_AI_API_KEY', 'test-key');
    makeFolder({ ownSetting: 'https://example.org', models: { reading: 'claude-opus-5.6' } });
    await show();
    await userEvent.click(screen.getByRole('button', { name: 'Remove stat.CO' }));
    await waitFor(() => expect(settings().categories).toEqual(['stat.ME']));

    const reads = await screen.findByLabelText(/Papers to read in full/);
    await waitFor(() => expect(reads).toBeEnabled());
    fireEvent.change(reads, { target: { value: '7' } });
    expect(settings().fullReads).toBe(12);
    fireEvent.blur(reads);
    await waitFor(() => expect(settings().fullReads).toBe(7));

    const grading = screen.getByLabelText(/^Grading/);
    expect(grading.options[0]).toHaveTextContent('Default (Gemini Helium)');
    await waitFor(() => expect(grading).toBeEnabled());
    fireEvent.change(grading, { target: { value: 'claude-haiku-5.5' } });
    await waitFor(() => expect(grading).toBeEnabled());
    fireEvent.change(screen.getByLabelText(/^Reading/), { target: { value: '' } });
    await waitFor(() => expect(settings().models).toEqual({ grading: 'claude-haiku-5.5' }));
    expect(settings().ownSetting).toBe('https://example.org');
  });

  it('checks each model once, and shows what its provider said', async () => {
    vi.stubEnv('GOOGLE_AI_API_KEY', 'test-key');
    makeFolder({ models: { reading: 'claude-opus-5.6' } });
    await show();
    await userEvent.click(screen.getByRole('button', { name: /Check the keys and models/ }));
    expect(await screen.findByText('✗ Claude Opus 5.6: Key refused.')).toBeVisible();
    expect(checked).toHaveLength(1);
    expect(checked[0].slots.map(({ model }) => model).sort()).toEqual([
      'claude-opus-5.6',
      'gemini-helium',
    ]);
  });

  it('shows a chosen model that Aparture no longer knows, and goes back to the default', async () => {
    vi.stubEnv('GOOGLE_AI_API_KEY', 'test-key');
    makeFolder({ models: { reading: 'removed-model' } });
    await show();
    const reading = screen.getByLabelText(/^Reading/);
    expect(reading.selectedOptions[0]).toHaveTextContent('removed-model (not available)');
    fireEvent.change(reading, { target: { value: '' } });
    await waitFor(() => expect(settings().models).toEqual({}));
  });

  it('says what the folder holds, and which key is missing', async () => {
    makeFolder();
    folder.write('memory/runs/2026-12-24/run.json', { run: '2026-12-24', form: 'app' });
    await show();
    expect(
      screen.getByText(/holds 1 run, the newest from 2026-12-24, and 0 reactions/)
    ).toBeVisible();
    expect(screen.getByText(/No provider has a key/)).toBeVisible();
    // Without old data in the browser or in reports, nothing is offered for copying.
    expect(screen.queryByRole('heading', { name: 'From an earlier version' })).toBeNull();
  });

  it('misses no key when every step has a model of its own server', async () => {
    vi.stubEnv('APARTURE_LLM_URL', 'http://127.0.0.1:1/v1');
    const steps = ['grading', 'ranking', 'reading', 'writing', 'checking'];
    makeFolder({ models: Object.fromEntries(steps.map((step) => [step, 'own-server/m'])) });
    await show();
    expect(screen.queryByText(/No provider has a key/)).toBeNull();
  });
});

describe('data of an earlier version', () => {
  const keep = (profile, events = []) => {
    const notes = [{ scope: 'writing', text: 'Short' }];
    const store = (key, value) => window.localStorage.setItem(key, JSON.stringify(value));
    store('aparture-profile', { content: profile, notes });
    store('aparture-feedback', { events });
    store('arxivAnalyzerState', { config: { selectedCategories: ['astro-ph.SR'] } });
  };
  const comment = { type: 'general-comment', text: 'Shorter', timestamp: 1_780_000_000_000 };
  const copy = () => userEvent.click(screen.getByRole('button', { name: /^Copy to the memory/ }));

  it('goes into a new folder, and names the files that could not be read', async () => {
    keep('I study dust.', [comment]);
    folder.write('reports/briefings/broken.json', '{');
    await show();
    await copy();
    const said = await screen.findByText(/Your profile was copied\./);
    expect(said).toHaveTextContent('Added 0 briefings, 1 reaction and 1 rule.');
    expect(said).toHaveTextContent('These files could not be read: broken.json.');
    expect(folder.read('memory/profile.md')).toBe('I study dust.\n');
    expect(settings().categories).toEqual(['astro-ph.SR']);
  });

  it('replaces another profile in the folder only when that is ticked', async () => {
    makeFolder();
    keep('I study dust.');
    await show();
    await copy();
    expect(await screen.findByText(/The folder kept its own profile/)).toBeVisible();
    expect(folder.read('memory/profile.md')).toBe('I study stars.\n');
    await userEvent.click(screen.getByRole('checkbox', { name: /Replace the profile/ }));
    await copy();
    expect(await screen.findByText(/the earlier one is among the earlier profiles/)).toBeVisible();
    expect(folder.read('memory/profile.md')).toBe('I study dust.\n');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it.each(['', BLANK_PROFILE_TEMPLATE])(
    'offers no replacement by an empty profile (%#)',
    async (profile) => {
      makeFolder();
      keep(profile, [comment]);
      await show();
      expect(screen.getByRole('button', { name: /^Copy to the memory/ })).toBeEnabled();
      expect(screen.queryByRole('checkbox')).toBeNull();
    }
  );

  it('is not looked for in damaged entries of the browser', async () => {
    makeFolder();
    window.localStorage.setItem('aparture-profile', '{');
    window.localStorage.setItem('aparture-feedback', '{"events": "none"}');
    await show();
    expect(screen.queryByRole('heading', { name: 'From an earlier version' })).toBeNull();
  });
});
