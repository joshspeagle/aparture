import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import PreBriefingGate from '../../components/shell/PreBriefingGate.jsx';
import RankedPaperCard from '../../components/results/RankedPaperCard.jsx';

const mkPaper = (id) => ({ id, arxivId: id, title: `Paper ${id}` });
const renderPaperCard = (p) => <div data-testid={`paper-${p.id}`}>{p.title}</div>;

const base = {
  renderPaperCard,
  onContinueAfterReview: () => {},
  onSkipRemainingGates: () => {},
  onAddGeneralComment: () => {},
};

describe('PreBriefingGate', () => {
  it('renders the continue banner', () => {
    render(<PreBriefingGate {...base} results={{ allAnalyzedPapers: [], finalRanking: [] }} />);
    expect(screen.getByRole('button', { name: /Continue to briefing/ })).toBeInTheDocument();
  });

  it('Continue fires the handler', () => {
    const onContinue = vi.fn();
    render(
      <PreBriefingGate
        {...base}
        onContinueAfterReview={onContinue}
        results={{ allAnalyzedPapers: [], finalRanking: [] }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Continue to briefing/ }));
    expect(onContinue).toHaveBeenCalled();
  });

  it('lists the notes that the briefing writer receives when there are too many', () => {
    render(<PreBriefingGate {...base} results={{ allAnalyzedPapers: [], finalRanking: [] }} />);
    for (let i = 1; i <= 6; i++) {
      fireEvent.click(screen.getByRole('button', { name: '+ Add a comment' }));
      fireEvent.change(screen.getByLabelText('General comment'), {
        target: { value: `note ${i}` },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    }
    const saved = screen.getByTestId('pre-briefing-saved-notes');
    expect(saved).toHaveTextContent(
      'Sent to the briefing writer with this run (the latest 5 notes)'
    );
    expect(saved).toHaveTextContent('note 6');
    expect(saved).not.toHaveTextContent('note 1');
  });

  it('Skip fires onSkipRemainingGates', () => {
    const onSkip = vi.fn();
    render(
      <PreBriefingGate
        {...base}
        onSkipRemainingGates={onSkip}
        results={{ allAnalyzedPapers: [], finalRanking: [] }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Skip remaining gates/i }));
    expect(onSkip).toHaveBeenCalled();
  });

  it.each([/Continue to briefing/, /Skip remaining gates/])(
    'typed text is saved before %s leaves the gate',
    (name) => {
      const calls = [];
      const paper = {
        id: 'a',
        title: 'Paper a',
        authors: ['A'],
        published: '2026-12-24',
        abstract: '',
        relevanceScore: 5,
      };
      render(
        <PreBriefingGate
          {...base}
          onAddGeneralComment={(text) => calls.push(text)}
          onContinueAfterReview={() => calls.push('left')}
          onSkipRemainingGates={() => calls.push('left')}
          results={{ allAnalyzedPapers: [], finalRanking: [] }}
        >
          <RankedPaperCard
            paper={{ ...paper, deepAnalysis: { summary: 's' } }}
            idx={1}
            showDeepAnalysis
            onComment={(_, text) => calls.push(text)}
          />
        </PreBriefingGate>
      );
      fireEvent.click(screen.getByRole('button', { name: /Add a comment/ }));
      fireEvent.change(screen.getByLabelText('General comment'), {
        target: { value: ' Lead with diffusion ' },
      });
      fireEvent.click(screen.getByTitle('Leave a comment on this paper'));
      fireEvent.change(screen.getByLabelText('Comment on this paper'), {
        target: { value: 'A sleeper' },
      });
      fireEvent.click(screen.getByRole('button', { name }));
      expect(calls).toHaveLength(3);
      expect(calls).toEqual(expect.arrayContaining(['Lead with diffusion', 'A sleeper']));
      expect(calls.at(-1)).toBe('left');
    }
  );

  it('shows the expander only when there are cut papers', () => {
    const { rerender } = render(
      <PreBriefingGate
        {...base}
        results={{ allAnalyzedPapers: [mkPaper('a')], finalRanking: [mkPaper('a')] }}
      />
    );
    expect(screen.queryByText(/more PDF-analyzed papers/)).not.toBeInTheDocument();
    rerender(
      <PreBriefingGate
        {...base}
        results={{ allAnalyzedPapers: [mkPaper('a'), mkPaper('b')], finalRanking: [mkPaper('a')] }}
      />
    );
    expect(screen.getByText(/more PDF-analyzed papers/)).toBeInTheDocument();
  });

  it('renders the reviewed content passed as children (the banner heads it)', () => {
    render(
      <PreBriefingGate {...base} results={{ allAnalyzedPapers: [], finalRanking: [] }}>
        <div data-testid="reviewed-content">analysis list</div>
      </PreBriefingGate>
    );
    // The banner's Continue control and the reviewed content both render; the
    // banner sits above the content (banner-at-head, matching gates 1 & 2).
    expect(screen.getByRole('button', { name: /Continue to briefing/ })).toBeInTheDocument();
    expect(screen.getByTestId('reviewed-content')).toBeInTheDocument();
  });
});

describe('PreBriefingGate — the note is addressed to the briefing writer (P1-7)', () => {
  it('saves the note tagged origin pre-briefing and echoes what will be sent', () => {
    const onAddGeneralComment = vi.fn();
    render(
      <PreBriefingGate
        {...base}
        onAddGeneralComment={onAddGeneralComment}
        results={{ allAnalyzedPapers: [], finalRanking: [] }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /add a comment/i }));
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: '  Lead with the diffusion-models cluster.  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    expect(onAddGeneralComment).toHaveBeenCalledWith(
      'Lead with the diffusion-models cluster.',
      undefined,
      { origin: 'pre-briefing' }
    );
    // Pre-fix the input collapsed back to "+ Add a comment" with no trace.
    expect(screen.getByTestId('pre-briefing-saved-notes')).toHaveTextContent(
      /Sent to the briefing writer with this run:.*Lead with the diffusion-models cluster\./
    );
  });
});

describe('PreBriefingGate — projected briefing spend', () => {
  const pricedConfig = {
    briefingModel: 'claude-haiku-5.5',
    quickSummaryModel: 'claude-haiku-5.5',
  };

  it('shows the briefing estimate when the models have registry pricing', () => {
    render(
      <PreBriefingGate
        {...base}
        config={pricedConfig}
        results={{ allAnalyzedPapers: [], finalRanking: [mkPaper('a'), mkPaper('b')] }}
      />
    );
    expect(screen.getByText(/Briefing over 2 papers — est\. \$\d+\.\d{2}/)).toBeInTheDocument();
  });

  it('hides the estimate when any involved model has no registry pricing', () => {
    render(
      <PreBriefingGate
        {...base}
        config={{ briefingModel: 'claude-haiku-5.5', quickSummaryModel: 'mystery-model' }}
        results={{ allAnalyzedPapers: [], finalRanking: [mkPaper('a')] }}
      />
    );
    expect(screen.queryByText(/Briefing over/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\$null/)).not.toBeInTheDocument();
  });

  it('hides the estimate when there is no config or no papers', () => {
    const { rerender } = render(
      <PreBriefingGate
        {...base}
        results={{ allAnalyzedPapers: [], finalRanking: [mkPaper('a')] }}
      />
    );
    expect(screen.queryByText(/Briefing over/)).not.toBeInTheDocument();
    rerender(
      <PreBriefingGate
        {...base}
        config={pricedConfig}
        results={{ allAnalyzedPapers: [], finalRanking: [] }}
      />
    );
    expect(screen.queryByText(/Briefing over/)).not.toBeInTheDocument();
  });
});
