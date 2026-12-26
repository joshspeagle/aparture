import { describe, it, expect } from 'vitest';
import { renderCheckCorpus } from '../../../lib/synthesis/checkCorpus.js';

// The check used to see full reports cut at 4000 characters and no comments of the
// reader, while the writer saw all of them, so grounded claims read as unsupported.
describe('renderCheckCorpus — the auditor sees what the writer saw', () => {
  const report =
    '## Summary\n\n' +
    'x'.repeat(5000) +
    '\n\n## Limitations\n\nThe speedup vanishes beyond 512 dimensions.';
  const paper = {
    arxivId: '2610.00001',
    title: 'Conditional Mean Flows',
    abstract: 'We propose conditional mean flows.',
    fullReport: report,
    quickSummary: 'A 5000-fold speedup on every benchmark.',
    engagement: { starred: true, dismissed: false, comments: ['skeptical of the evaluation'] },
  };

  it('includes the full report untruncated, so late sections stay checkable', () => {
    const out = renderCheckCorpus([paper]);
    expect(out).toContain('The speedup vanishes beyond 512 dimensions.');
    expect(out).not.toContain('[...truncated]');
  });

  it('includes the user’s engagement', () => {
    const out = renderCheckCorpus([paper]);
    expect(out).toContain('User engagement: starred');
    expect(out).toContain('User comments:\n    - skeptical of the evaluation');
  });

  it('names the authors only when the caller passes them', () => {
    expect(renderCheckCorpus([{ ...paper, authors: ['A. Talts', 'M. Betancourt'] }])).toContain(
      '  Title: Conditional Mean Flows\n  Authors: A. Talts, M. Betancourt\n'
    );
    expect(renderCheckCorpus([paper])).not.toContain('Authors');
    expect(renderCheckCorpus([{ ...paper, authors: [] }])).not.toContain('Authors');
  });

  it('leaves out quick summaries, which the writer never saw', () => {
    expect(renderCheckCorpus([paper])).not.toContain('5000-fold');
  });

  it('renders an empty corpus explicitly', () => {
    expect(renderCheckCorpus([])).toBe('(no papers)');
  });
});
