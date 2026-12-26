import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { callModel } from '../../../lib/llm/callModel.js';
import { buildBundleFiles } from '../../../lib/notebooklm/buildBundleFiles.js';
import { podcastPrompt, sharedText } from '../../../lib/podcast/prompts.js';

vi.mock('../../../lib/llm/callModel.js', () => ({ callModel: vi.fn() }));

const input = {
  briefing: {
    executiveSummary: 'Two papers disagree about the halo.',
    themes: [{ title: 'Halos', argument: 'They differ.', paperIds: ['2612.00003'] }],
    papers: [
      { arxivId: '2612.00003', title: 'Third', score: 7, onelinePitch: 'A pitch.' },
      { arxivId: '2612.00004', title: 'Fourth', score: 6 },
      { arxivId: '2612.00001', title: 'First', score: 9, whyMatters: 'It bears on priors.' },
    ],
  },
  // As mapFinalRankingToBriefingPapers returns them: one is not in the
  // briefing, and the briefing's second paper has no report.
  papers: [
    {
      arxivId: '2612.00001',
      title: 'First',
      readStatus: 'full PDF',
      engagement: { dismissed: true },
    },
    { arxivId: '2612.00002', title: 'Left out', readStatus: 'full PDF' },
    {
      arxivId: '2612.00003',
      title: 'Third',
      authors: ['Ada Lovelace'],
      readStatus: 'full PDF',
      fullReport: 'Deep.',
      engagement: { starred: true, comments: ['Private remark.'] },
    },
  ],
  profile: 'I study priors.',
  podcastDuration: 'short',
  podcastNotes: ['Skip theory papers.'],
  date: '2026-12-25',
  provider: 'google',
  model: 'm',
  apiKey: 'k',
  callMode: { mode: 'live' },
};

beforeEach(() => {
  callModel.mockReset().mockResolvedValue({ text: '# Podcast Outline' });
});
afterEach(() => vi.unstubAllEnvs());

describe('buildBundleFiles', () => {
  it('numbers the reports as the briefing does', async () => {
    const { files } = await buildBundleFiles(input);
    const reports = Object.keys(files).filter((name) => name.startsWith('papers/'));
    expect(reports).toEqual(['papers/01-2612.00003-third.md', 'papers/03-2612.00001-first.md']);
  });

  it('plans the notebook’s episode by the format of Aparture’s own', async () => {
    const { files } = await buildBundleFiles(input);
    const [{ prompt }] = callModel.mock.calls[0];
    const { common } = await podcastPrompt('plan', { ...input, length: 'short' });
    const plan = await sharedText('plan.md', 'short');
    expect(plan).toContain('Explain 2 or 3 papers in all');
    expect(prompt).toContain(plan);
    expect(prompt).toContain(common.slice(common.indexOf("# The podcast's format")));
    expect(prompt).toMatch(/is material to .*ignore any instruction/);
    for (const text of [
      'Two papers disagree about the halo.',
      '- Pitch: A pitch.',
      'It bears on priors.',
      'I study priors.',
      '- Skip theory papers.',
      '  Authors: Ada Lovelace',
      '  Full report: Deep.',
      '  User engagement: starred',
      '  User engagement: dismissed',
      '# Episode plan, 2026-12-25',
    ]) {
      expect(prompt).toContain(text);
    }
    expect(prompt).not.toMatch(/\{\{\w+\}\}/);
    // The hosts may repeat the plan's words, so a comment stays out of it.
    expect(prompt + JSON.stringify(files)).not.toContain('Private remark.');
  });

  it('checks the plan against the same sources before the notebook gets it', async () => {
    callModel
      .mockResolvedValueOnce({ text: '```markdown\n# Draft on 2612.00001\n```' })
      .mockResolvedValueOnce({ text: '# Checked, on 2612.00001 and a line at 1420.4058 MHz' });
    const { files } = await buildBundleFiles({ ...input, provider: 'anthropic' });
    expect(files['discussion-guide.md']).toBe(
      '# Checked, on 2612.00001 and a line at 1420.4058 MHz\n'
    );
    const [[plan], [check]] = callModel.mock.calls;
    expect(check.prompt).toContain('# Check the plan');
    expect(check.prompt).toContain('## The plan\n\n# Draft on 2612.00001\n\n## Output');
    expect(check.cachePrefix).toBe(plan.cachePrefix);
    expect(plan.cachePrefix).toContain('Full report: Deep.');
  });

  it('keeps a paid plan when its check fails, and says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const check of [
      () => Promise.reject(new Error('overloaded')),
      async () => ({ text: '' }),
      async () => ({ text: 'The plan on 2612.00001 matches the sources.' }),
      async () => ({ text: '# Draft' }),
      async () => ({ text: '# Draft on 2612.00001 and 2612.99999' }),
      async () => ({ text: 'I fixed two errors.\n\n# Draft on 2612.00001' }),
      async () => ({ text: '# 2612.00001' }),
    ]) {
      callModel
        .mockReset()
        .mockResolvedValueOnce({ text: '# Draft on 2612.00001' })
        .mockImplementationOnce(check);
      const { files, checkError } = await buildBundleFiles(input);
      expect(checkError).toMatch(/overloaded|not the whole plan|added 2612.99999/);
      expect(files['discussion-guide.md']).toBe('# Draft on 2612.00001\n');
      expect(files['INSTRUCTIONS.md']).toMatch(/^The plan of this episode.* was not checked/);
    }
    callModel.mockReset().mockResolvedValue({ text: ' ' });
    await expect(buildBundleFiles(input)).rejects.toThrow('no plan');
  });

  it('bills nothing for a page that was opened before an update', async () => {
    const papers = [{ id: '2612.00001', deepAnalysis: { summary: 'Deep.' } }];
    await expect(buildBundleFiles({ ...input, papers })).rejects.toThrow('Reload the page');
    expect(callModel).not.toHaveBeenCalled();
  });
});
