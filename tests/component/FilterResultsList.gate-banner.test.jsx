import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import FilterResultsList from '../../components/filter/FilterResultsList.jsx';

const mkPaper = (id) => ({
  id,
  arxivId: id,
  title: `Paper ${id}`,
  authors: ['A'],
  originalVerdict: 'YES',
});
const results = { yes: [mkPaper('a')], maybe: [], no: [], inProgress: false };
const sorted = { scoredYesCount: 0, scoredMaybeCount: 0 };

const base = {
  filterResults: results,
  filterSortedPapers: sorted,
  onSetVerdict: () => {},
  onContinueAfterFilter: () => {},
  onSkipRemainingGates: () => {},
};

describe('FilterResultsList gate banner', () => {
  it('shows the banner at filter-review stage', () => {
    render(
      <FilterResultsList {...base} processing={{ stage: 'filter-review', isRunning: true }} />
    );
    expect(screen.getByText(/Review the filter's verdicts/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Continue to scoring/ })).toBeInTheDocument();
  });

  it('hides the banner at non-gate stages', () => {
    render(<FilterResultsList {...base} processing={{ stage: 'scoring', isRunning: true }} />);
    expect(screen.queryByRole('button', { name: /Continue to scoring/ })).not.toBeInTheDocument();
  });

  it('Continue fires onContinueAfterFilter', () => {
    const onContinue = vi.fn();
    render(
      <FilterResultsList
        {...base}
        onContinueAfterFilter={onContinue}
        processing={{ stage: 'filter-review', isRunning: true }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Continue to scoring/ }));
    expect(onContinue).toHaveBeenCalled();
  });

  it('Skip fires onSkipRemainingGates', () => {
    const onSkip = vi.fn();
    render(
      <FilterResultsList
        {...base}
        onSkipRemainingGates={onSkip}
        processing={{ stage: 'filter-review', isRunning: true }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Skip remaining gates/i }));
    expect(onSkip).toHaveBeenCalled();
  });

  it('a row shows the abstract and the arXiv link', () => {
    const paper = { ...mkPaper('2610.17146'), abstract: 'We measure a thing.' };
    render(<FilterResultsList {...base} filterResults={{ ...results, yes: [paper] }} />);
    expect(screen.getByRole('link', { name: 'arXiv:2610.17146' })).toHaveAttribute(
      'href',
      'https://arxiv.org/abs/2610.17146'
    );
    expect(screen.getByText('We measure a thing.')).toBeInTheDocument();
  });

  it('a verdict group is one tab stop, and arrow keys move the focus alone', () => {
    const onSetVerdict = vi.fn();
    render(<FilterResultsList {...base} onSetVerdict={onSetVerdict} />);
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    radios[0].focus();
    // Alt+Left goes back in the browser.
    expect(fireEvent.keyDown(radios[0], { key: 'ArrowLeft', altKey: true })).toBe(true);
    expect(radios[0]).toHaveFocus();
    fireEvent.keyDown(radios[0], { key: 'ArrowLeft' });
    expect(radios[2]).toHaveFocus();
    fireEvent.keyDown(radios[2], { key: 'ArrowRight' });
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(radios[1]).toHaveFocus();
    expect(onSetVerdict).not.toHaveBeenCalled();
  });
});
