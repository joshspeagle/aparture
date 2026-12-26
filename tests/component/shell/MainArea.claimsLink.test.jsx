import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useAnalyzerStore, initialState } from '../../../stores/analyzerStore.js';

vi.mock('../../../components/feedback/FeedbackPanel.jsx', () => ({ default: () => null }));
import MainArea from '../../../components/shell/MainArea.jsx';

const entry = {
  id: 'b1',
  date: '2026-12-25',
  briefing: { executiveSummary: 'Lede.', themes: [], papers: [] },
  generationMetadata: {
    hallucinationCheck: {
      verdict: 'YES',
      justification: 'One number is unsupported.',
      retryNote: 'A second draft did worse in the claims check, so this is the first draft.',
      flaggedClaims: [
        {
          excerpt: 'reaches 94 per cent',
          paperArxivId: '2612.00001',
          severity: 'unsupported',
          concern: 'The abstract says 49.',
        },
      ],
    },
  },
};

const scrollIntoView = vi.fn();
beforeEach(() => {
  useAnalyzerStore.setState(initialState());
  window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
});
afterEach(() => {
  delete window.HTMLElement.prototype.scrollIntoView;
});

describe('MainArea — the claims-check warning', () => {
  it('opens the flagged claims and moves to them', () => {
    render(
      <MainArea
        activeView="briefing:b1"
        selectedEntry={entry}
        selectedStatus="loaded"
        processing={{ isRunning: false }}
      />
    );
    expect(screen.queryByText(/reaches 94 per cent/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'claims check flagged 1 claim' }));

    expect(screen.getByText(/reaches 94 per cent/)).toBeInTheDocument();
    expect(screen.getByText(/A second draft did worse/)).toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toHaveTextContent('reaches 94 per cent');

    fireEvent.click(screen.getByRole('button', { name: /Generation details/ }));
    expect(screen.queryByText(/reaches 94 per cent/)).not.toBeInTheDocument();
  });
});
