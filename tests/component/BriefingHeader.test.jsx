import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import BriefingHeader from '../../components/briefing/BriefingHeader.jsx';

describe('BriefingHeader', () => {
  it('renders date, tagline, and stats line', () => {
    render(
      <BriefingHeader
        date="April 13, 2026"
        papersInFocus={5}
        papersScreened={287}
        readingTimeMinutes={14}
      />
    );
    expect(screen.getByText(/DAILY BRIEFING/i)).toBeInTheDocument();
    expect(screen.getByText(/April 13, 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Bringing the arXiv into focus/i)).toBeInTheDocument();
    expect(screen.getByText(/5 papers in focus/)).toBeInTheDocument();
    expect(screen.getByText(/287 screened/)).toBeInTheDocument();
    expect(screen.getByText(/~14 min/)).toBeInTheDocument();
  });

  it('omits the screened segment when papersScreened is null (unrecorded archive)', () => {
    render(
      <BriefingHeader
        date="April 13, 2026"
        papersInFocus={5}
        papersScreened={null}
        readingTimeMinutes={14}
      />
    );
    expect(screen.getByText(/5 papers in focus/)).toBeInTheDocument();
    expect(screen.queryByText(/screened/)).not.toBeInTheDocument();
    expect(screen.getByText(/~14 min/)).toBeInTheDocument();
  });

  it('states the announcement dates when they were recorded', () => {
    render(
      <BriefingHeader
        date="December 23, 2026"
        papersInFocus={5}
        papersScreened={300}
        coverage={{ from: '2026-12-18', to: '2026-12-22', through: '2026-12-23' }}
        readingTimeMinutes={14}
      />
    );
    expect(
      screen.getByText(/300 screened · announced Dec 18 to Dec 22 · ~14 min/)
    ).toBeInTheDocument();
  });

  it('still renders a genuine zero screened count', () => {
    render(
      <BriefingHeader
        date="April 13, 2026"
        papersInFocus={5}
        papersScreened={0}
        readingTimeMinutes={14}
      />
    );
    expect(screen.getByText(/0 screened/)).toBeInTheDocument();
  });
});
