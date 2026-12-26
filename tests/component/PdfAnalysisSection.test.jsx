import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import PdfAnalysisSection from '../../components/settings/sections/PdfAnalysisSection.jsx';

const note = /50 PDFs are read and paid for, and 30 of them reach the briefing/;
const renderWith = (finalOutputCount) =>
  render(
    <PdfAnalysisSection
      config={{ maxDeepAnalysis: 50, finalOutputCount }}
      setConfig={vi.fn()}
      processing={{ isRunning: false }}
    />
  );

describe('PdfAnalysisSection', () => {
  it('says when the shortlist leaves out papers whose PDFs are read', () => {
    renderWith(30);
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  it('says nothing when every analyzed paper reaches the briefing', () => {
    renderWith(50);
    expect(screen.queryByText(note)).toBeNull();
  });
});
