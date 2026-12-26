import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import ModelSelect from '../../../components/ui/ModelSelect.jsx';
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
});
