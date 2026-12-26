import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ModelSelect from '../../../components/ui/ModelSelect.jsx';
import { useAnalyzerStore } from '../../../stores/analyzerStore.js';
import { AVAILABLE_MODELS } from '../../../utils/models.js';

const labels = () => screen.getAllByRole('option').map((o) => o.textContent);

describe('ModelSelect', () => {
  it('lists every model and marks the backups', () => {
    render(<ModelSelect value="gemini-helium" onChange={() => {}} />);
    expect(labels()).toHaveLength(AVAILABLE_MODELS.length);
    expect(labels()).toContain('Gemini Helium');
    expect(labels().filter((l) => l.endsWith('(backup)'))).toEqual([
      'Claude Opus 5.5 (backup)',
      'Gemini 4 Carbon (backup)',
      'Gemini 4 Hydrogen (backup)',
    ]);
  });

  it('offers a "no model" choice when given a label for it', () => {
    render(<ModelSelect value="" onChange={() => {}} emptyLabel="None" />);
    expect(labels()[0]).toBe('None');
    expect(screen.getByRole('combobox')).toHaveValue('');
  });

  it('adds the models named in .env.local', () => {
    useAnalyzerStore.setState({ namedModels: ['own-server/qwen3.8:27b'] });
    render(<ModelSelect value="gemini-helium" onChange={() => {}} />);
    expect(labels().at(-1)).toBe('qwen3.8:27b (your server)');
    useAnalyzerStore.setState({ namedModels: [] });
  });

  it('keeps showing a chosen model that is no longer named there', () => {
    render(<ModelSelect value="openrouter/qwen/qwen4-max" onChange={() => {}} />);
    expect(screen.getByRole('combobox')).toHaveValue('openrouter/qwen/qwen4-max');
    expect(labels().at(-1)).toBe('qwen/qwen4-max (OpenRouter)');
  });
});
