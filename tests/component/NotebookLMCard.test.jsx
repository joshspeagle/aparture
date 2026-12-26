import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import NotebookLMCard from '../../components/notebooklm/NotebookLMCard.jsx';

const baseProps = {
  podcastDuration: 'default',
  setPodcastDuration: () => {},
  notebookLMModel: 'gemini-3.1-pro',
  setNotebookLMModel: () => {},
  processing: { isRunning: false },
  entry: { id: 'x', briefing: {} },
};

describe('NotebookLMCard', () => {
  it('offers the three length presets and names the notebook option to pick', () => {
    const setPodcastDuration = vi.fn();
    render(
      <NotebookLMCard
        {...baseProps}
        podcastDuration="short"
        setPodcastDuration={setPodcastDuration}
      />
    );
    const select = screen.getByRole('combobox', { name: /Length/i });
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['short', 'default', 'long']);
    expect(select.value).toBe('short');
    expect(screen.getByText('Shorter')).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'long' } });
    expect(setPodcastDuration).toHaveBeenCalledWith('long');
  });

  it('shows a saved minute count as its preset', () => {
    render(<NotebookLMCard {...baseProps} podcastDuration={20} />);
    expect(screen.getByRole('combobox', { name: /Length/i }).value).toBe('default');
  });
});
