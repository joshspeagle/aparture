import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ScoreReviewSurface from '../../../components/score-review/ScoreReviewSurface.jsx';
import ScopedCommentInput from '../../../components/feedback/ScopedCommentInput.jsx';

const mkPaper = (id, score) => ({
  id,
  arxivId: id,
  title: `Paper ${id}`,
  relevanceScore: score,
  filterSummary: `summary ${id}`,
  scoreJustification: `justification ${id}`,
});

describe('ScoreReviewSurface', () => {
  it('renders the score-review subhead copy', () => {
    render(
      <ScoreReviewSurface
        availablePapers={[mkPaper('a', 8)]}
        maxDeepAnalysis={1}
        starredIds={new Set()}
        dismissedIds={new Set()}
        onStar={() => {}}
        onDismiss={() => {}}
        onContinue={() => {}}
      />
    );
    expect(screen.getByText(/Review your scored papers before PDF analysis/i)).toBeInTheDocument();
  });

  it('Continue saves typed text, and leaves cancelled or unchanged text alone', () => {
    const onScoped = vi.fn();
    const onAddPaperComment = vi.fn();
    const props = {
      availablePapers: [mkPaper('a', 8), mkPaper('b', 7)],
      maxDeepAnalysis: 2,
      starredIds: new Set(),
      dismissedIds: new Set(),
      onStar: () => {},
      onDismiss: () => {},
      onContinue: () => {},
      onAddPaperComment,
    };
    const scoped = (savedText) => (
      <ScopedCommentInput
        scope={{ kind: 'score-review' }}
        triggerLabel="+ note"
        savedText={savedText}
        onSave={onScoped}
      />
    );
    const { rerender } = render(<ScoreReviewSurface {...props} scopedCommentInput={scoped('')} />);
    const leave = () => fireEvent.click(screen.getByRole('button', { name: /Continue to PDF/ }));

    fireEvent.click(screen.getByRole('button', { name: '+ note' }));
    fireEvent.change(screen.getByLabelText('Feedback on this scoring round'), {
      target: { value: 'More applied papers' },
    });
    const openers = screen.getAllByRole('button', { name: /add comment/ });
    fireEvent.click(openers[0]);
    fireEvent.change(screen.getByLabelText('Comment on this paper'), {
      target: { value: 'Cancelled' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(openers[1]);
    fireEvent.change(screen.getByLabelText('Comment on this paper'), {
      target: { value: 'Kept' },
    });
    leave();
    expect(onScoped.mock.calls.map(([e]) => e.text)).toEqual(['More applied papers']);
    expect(onAddPaperComment.mock.calls).toEqual([[{ arxivId: 'b', text: 'Kept' }]]);

    // Reopened and not edited: the saved note keeps its date and status.
    rerender(<ScoreReviewSurface {...props} scopedCommentInput={scoped('More applied papers')} />);
    fireEvent.click(screen.getByRole('button', { name: /feedback saved/ }));
    leave();
    expect(onScoped).toHaveBeenCalledTimes(1);
  });

  it('shows what the reader needs to judge a paper', () => {
    const paper = {
      ...mkPaper('2610.17146', 6.7),
      authors: ['A. One', 'B. Two', 'C. Three'],
      abstract: 'We measure a thing.',
      isDuplicate: true,
      firstSeenDate: '2026-10-01',
    };
    render(
      <ScoreReviewSurface
        availablePapers={[paper]}
        maxDeepAnalysis={1}
        starredIds={new Set()}
        dismissedIds={new Set()}
        onStar={() => {}}
        onDismiss={() => {}}
        onContinue={() => {}}
      />
    );
    expect(screen.getByRole('link', { name: 'arXiv:2610.17146' })).toHaveAttribute(
      'href',
      'https://arxiv.org/abs/2610.17146'
    );
    expect(screen.getByText(/A\. One et al\./)).toBeInTheDocument();
    expect(screen.getByText('We measure a thing.')).toBeInTheDocument();
    expect(screen.getByText('seen 2026-10-01')).toBeInTheDocument();
  });

  // Harvested papers carry only `id`; the row used to print a blank ID.
  it('shows the arXiv ID of a harvested paper that has no arxivId field', () => {
    const { arxivId: _omit, ...harvested } = mkPaper('2610.17146', 6.7);
    render(
      <ScoreReviewSurface
        availablePapers={[harvested]}
        maxDeepAnalysis={1}
        starredIds={new Set()}
        dismissedIds={new Set()}
        onStar={() => {}}
        onDismiss={() => {}}
        onContinue={() => {}}
      />
    );
    expect(screen.getByRole('link', { name: 'arXiv:2610.17146' })).toBeInTheDocument();
  });

  it('renders the title with paper count', () => {
    render(
      <ScoreReviewSurface
        availablePapers={[mkPaper('a', 8), mkPaper('b', 7)]}
        maxDeepAnalysis={1}
        starredIds={new Set()}
        dismissedIds={new Set()}
        onStar={() => {}}
        onDismiss={() => {}}
        onContinue={() => {}}
      />
    );
    expect(screen.getByText(/Score review.*2 papers/i)).toBeInTheDocument();
  });

  it('renders top-N group expanded by default with paper title', () => {
    render(
      <ScoreReviewSurface
        availablePapers={[mkPaper('a', 8), mkPaper('b', 7), mkPaper('c', 6)]}
        maxDeepAnalysis={2}
        starredIds={new Set()}
        dismissedIds={new Set()}
        onStar={() => {}}
        onDismiss={() => {}}
        onContinue={() => {}}
      />
    );
    expect(screen.getByText('Paper a')).toBeInTheDocument();
    expect(screen.getByText('Paper b')).toBeInTheDocument();
    // Borderline (Paper c) collapsed by default
    expect(screen.queryByText('Paper c')).not.toBeInTheDocument();
  });

  it('Continue button calls onContinue', () => {
    const onContinue = vi.fn();
    render(
      <ScoreReviewSurface
        availablePapers={[mkPaper('a', 8)]}
        maxDeepAnalysis={1}
        starredIds={new Set()}
        dismissedIds={new Set()}
        onStar={() => {}}
        onDismiss={() => {}}
        onContinue={onContinue}
      />
    );
    fireEvent.click(screen.getByText(/Continue to PDF analysis/));
    expect(onContinue).toHaveBeenCalled();
  });

  it('star click on a top-N row calls onStar with the paper id', () => {
    const onStar = vi.fn();
    render(
      <ScoreReviewSurface
        availablePapers={[mkPaper('a', 8)]}
        maxDeepAnalysis={1}
        starredIds={new Set()}
        dismissedIds={new Set()}
        onStar={onStar}
        onDismiss={() => {}}
        onContinue={() => {}}
      />
    );
    fireEvent.click(screen.getByTestId('ms-star-a'));
    expect(onStar).toHaveBeenCalledWith('a');
  });

  it('dismiss click calls onDismiss with paper id', () => {
    const onDismiss = vi.fn();
    render(
      <ScoreReviewSurface
        availablePapers={[mkPaper('a', 8)]}
        maxDeepAnalysis={1}
        starredIds={new Set()}
        dismissedIds={new Set()}
        onStar={() => {}}
        onDismiss={onDismiss}
        onContinue={() => {}}
      />
    );
    fireEvent.click(screen.getByTestId('ms-dismiss-a'));
    expect(onDismiss).toHaveBeenCalledWith('a');
  });

  it('renders skip-remaining-gates link when handler provided', () => {
    const onSkipRemaining = vi.fn();
    render(
      <ScoreReviewSurface
        availablePapers={[mkPaper('a', 8)]}
        maxDeepAnalysis={1}
        starredIds={new Set()}
        dismissedIds={new Set()}
        onStar={() => {}}
        onDismiss={() => {}}
        onContinue={() => {}}
        onSkipRemaining={onSkipRemaining}
      />
    );
    const link = screen.getByText(/Skip remaining gates this run/i);
    expect(link).toBeInTheDocument();
    fireEvent.click(link);
    expect(onSkipRemaining).toHaveBeenCalled();
  });

  it('expanding borderline group reveals its rows', () => {
    render(
      <ScoreReviewSurface
        availablePapers={[mkPaper('a', 8), mkPaper('b', 7), mkPaper('c', 6)]}
        maxDeepAnalysis={1}
        starredIds={new Set()}
        dismissedIds={new Set()}
        onStar={() => {}}
        onDismiss={() => {}}
        onContinue={() => {}}
      />
    );
    // Paper b is borderline (slice(1, 1+min(1,50))=slice(1,2)), collapsed by default
    expect(screen.queryByText('Paper b')).not.toBeInTheDocument();
    const borderlineToggle = screen.getByText(/Borderline/);
    fireEvent.click(borderlineToggle);
    expect(screen.getByText('Paper b')).toBeInTheDocument();
  });

  it('💬 add comment button appears on each top-N row when onAddPaperComment provided', () => {
    render(
      <ScoreReviewSurface
        availablePapers={[mkPaper('a', 8)]}
        maxDeepAnalysis={1}
        starredIds={new Set()}
        dismissedIds={new Set()}
        onStar={() => {}}
        onDismiss={() => {}}
        onContinue={() => {}}
        onAddPaperComment={() => {}}
      />
    );
    expect(screen.getByText(/add comment/i)).toBeInTheDocument();
  });

  it('saving a row comment fires onAddPaperComment with arxivId + text', () => {
    const onAddPaperComment = vi.fn();
    render(
      <ScoreReviewSurface
        availablePapers={[mkPaper('a', 8)]}
        maxDeepAnalysis={1}
        starredIds={new Set()}
        dismissedIds={new Set()}
        onStar={() => {}}
        onDismiss={() => {}}
        onContinue={() => {}}
        onAddPaperComment={onAddPaperComment}
      />
    );
    fireEvent.click(screen.getByText(/add comment/i));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'borderline pick' } });
    fireEvent.click(screen.getByText(/^save$/i));
    expect(onAddPaperComment).toHaveBeenCalledWith(
      expect.objectContaining({ arxivId: 'a', text: 'borderline pick' })
    );
  });
});

describe('ScoreReviewSurface — projected PDF spend', () => {
  const base = {
    starredIds: new Set(),
    dismissedIds: new Set(),
    onStar: () => {},
    onDismiss: () => {},
    onContinue: () => {},
  };

  it('shows the live-selection estimate when the PDF model has registry pricing', () => {
    render(
      <ScoreReviewSurface
        {...base}
        availablePapers={[mkPaper('a', 8), mkPaper('b', 7)]}
        maxDeepAnalysis={1}
        pdfModel="claude-sonnet-5.6"
      />
    );
    expect(
      screen.getByText(/1 paper will be read in full, est\. \$\d+\.\d{2} \(Claude Sonnet 5\.6\)/)
    ).toBeInTheDocument();
  });

  it('updates as stars and dismissals change the selection', () => {
    const { rerender } = render(
      <ScoreReviewSurface
        {...base}
        availablePapers={[mkPaper('a', 8), mkPaper('b', 7)]}
        maxDeepAnalysis={1}
        pdfModel="claude-sonnet-5.6"
      />
    );
    expect(screen.getByText(/1 paper will be read in full/)).toBeInTheDocument();
    // Starring the borderline paper grows the additive set to 2.
    rerender(
      <ScoreReviewSurface
        {...base}
        starredIds={new Set(['b'])}
        availablePapers={[mkPaper('a', 8), mkPaper('b', 7)]}
        maxDeepAnalysis={1}
        pdfModel="claude-sonnet-5.6"
      />
    );
    expect(screen.getByText(/2 papers will be read in full/)).toBeInTheDocument();
    // Dismissing the top paper shrinks it back to 1.
    rerender(
      <ScoreReviewSurface
        {...base}
        starredIds={new Set(['b'])}
        dismissedIds={new Set(['a'])}
        availablePapers={[mkPaper('a', 8), mkPaper('b', 7)]}
        maxDeepAnalysis={1}
        pdfModel="claude-sonnet-5.6"
      />
    );
    expect(screen.getByText(/1 paper will be read in full/)).toBeInTheDocument();
  });

  it('hides the estimate when the PDF model has no registry pricing', () => {
    render(
      <ScoreReviewSurface
        {...base}
        availablePapers={[mkPaper('a', 8)]}
        maxDeepAnalysis={1}
        pdfModel="mystery-model"
      />
    );
    expect(screen.queryByText(/will be read in full/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\$null/)).not.toBeInTheDocument();
  });

  it('hides the estimate when no PDF model is provided', () => {
    render(
      <ScoreReviewSurface {...base} availablePapers={[mkPaper('a', 8)]} maxDeepAnalysis={1} />
    );
    expect(screen.queryByText(/will be read in full/)).not.toBeInTheDocument();
  });
});
