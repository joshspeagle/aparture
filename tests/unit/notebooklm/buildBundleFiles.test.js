import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { callModel } from '../../../lib/llm/callModel.js';
import { buildBundleFiles } from '../../../lib/notebooklm/buildBundleFiles.js';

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
  // By score, as a run ranks them: one is not in the briefing, and the
  // briefing's second paper has no report.
  papers: [
    { id: '2612.00001', title: 'First', finalScore: 9, engagement: { dismissed: true } },
    { id: '2612.00002', title: 'Left out', finalScore: 8 },
    {
      id: '2612.00003',
      title: 'Third',
      finalScore: 7,
      deepAnalysis: { summary: 'Deep.' },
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
  it('gives a paper the same [P#] in the briefing, its report, and the guide’s prompt', async () => {
    const files = await buildBundleFiles(input);
    const reports = Object.keys(files).filter((name) => name.startsWith('papers/'));
    expect(reports).toEqual(['papers/01-2612.00003-third.md', 'papers/03-2612.00001-first.md']);
    for (const name of reports) {
      const title = files[name].match(/^# (\[P\d+\] .*)$/m)[1];
      expect(files['briefing.md']).toContain(`### ${title}\n`);
    }
    const [{ prompt }] = callModel.mock.calls[0];
    expect(prompt).toMatch(/"index": 3,\s+"arxivId": "2612.00001"/);
  });

  it('gives the outline what its instructions refer to', async () => {
    await buildBundleFiles(input);
    const [{ prompt }] = callModel.mock.calls[0];
    for (const text of [
      'Two papers disagree about the halo.',
      '"pitch": "A pitch."',
      '"whyItMatters": "It bears on priors."',
      'I study priors.',
      '- Skip theory papers.',
    ]) {
      expect(prompt).toContain(text);
    }
    const [third, fourth, first] = JSON.parse(
      prompt.match(/\n(\[\n {2}\{\n {4}"index"[\s\S]*?\n\])/)[1]
    );
    expect(third).toMatchObject({ starred: true, read: 'full PDF' });
    expect(fourth).toMatchObject({ read: 'abstract only' });
    expect(first).toMatchObject({ dismissed: true });
    expect(first).not.toHaveProperty('starred');
    expect(prompt).not.toContain('Private remark.');
    expect(prompt).not.toMatch(/\{\{\w+\}\}/);
  });

  it('caches the part of the prompt that stays the same from day to day', async () => {
    await buildBundleFiles({ ...input, provider: 'anthropic' });
    const [{ prompt, cachePrefix }] = callModel.mock.calls[0];
    expect(cachePrefix).toContain('I study priors.');
    expect(cachePrefix).not.toContain('disagree about the halo');
    expect(prompt.startsWith('Two papers disagree about the halo.')).toBe(true);
  });
});
