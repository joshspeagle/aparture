import { describe, it, expect } from 'vitest';
import { renderPaperReport } from '../../../lib/notebooklm/renderPaperReport.js';

const paper = {
  arxivId: '2504.01234',
  title: 'Circuit-level analysis of reasoning',
  authors: ['Ada Lovelace', 'Alan Turing'],
  abstract: 'We analyse circuits.',
  score: 9.2,
  scoringJustification: 'Directly engages your stated interest in interpretability.',
  readStatus: 'full PDF',
  fullReport: '## Summary\n\nThe paper introduces a circuit-analysis framework.',
};

describe('renderPaperReport', () => {
  it('holds what the hosts say about a paper, and no score', () => {
    const { filename, content } = renderPaperReport(paper, 1);
    expect(filename).toBe('papers/01-2504.01234-circuit-level-analysis-of-reasoning.md');
    expect(content).toBe(`# Circuit-level analysis of reasoning

**arXiv:** 2504.01234
**Authors:** Ada Lovelace, Alan Turing
**Read:** full PDF

## Abstract

We analyse circuits.

## Summary

The paper introduces a circuit-analysis framework.
`);
  });

  it('zero-pads indices to two digits and truncates long slugs to 60 chars', () => {
    const longTitle = {
      ...paper,
      title:
        'A very long title that keeps going and going and definitely exceeds sixty characters by a wide margin',
    };
    const { filename } = renderPaperReport(longTitle, 9);
    expect(filename).toMatch(/^papers\/09-2504\.01234-/);
    const slug = filename.split('-').slice(2).join('-').replace(/\.md$/, '');
    expect(slug.length).toBeLessThanOrEqual(60);
  });

  it('says so when only the abstract was read, and leaves out what is missing', () => {
    const { content } = renderPaperReport(
      { arxivId: '2504.09999', title: 'Abstract only', readStatus: 'abstract only' },
      3
    );
    expect(content).toBe(
      '# Abstract only\n\n**arXiv:** 2504.09999\n**Read:** abstract only\n\nOnly the abstract was read.\n'
    );
  });

  it('sanitizes the slash in old-style arXiv ids for the ZIP entry name', () => {
    const oldStyle = { ...paper, arxivId: 'astro-ph/0601001', title: 'An old identifier' };
    const { filename, content } = renderPaperReport(oldStyle, 2);
    // Filename must stay flat under papers/ — no nested folder from the '/'.
    expect(filename).toBe('papers/02-astro-ph-0601001-an-old-identifier.md');
    // The report body keeps the REAL id.
    expect(content).toContain('**arXiv:** astro-ph/0601001');
  });

  it('sanitizes backslashes and dot-dot segments in ZIP entry names', () => {
    const hostile = { ...paper, arxivId: '..\\foo/../bar', title: 'Traversal' };
    const { filename } = renderPaperReport(hostile, 4);
    expect(filename).not.toContain('..');
    expect(filename).not.toContain('\\');
    expect(filename.startsWith('papers/04-')).toBe(true);
    expect(filename.slice('papers/'.length)).not.toContain('/');
  });
});
