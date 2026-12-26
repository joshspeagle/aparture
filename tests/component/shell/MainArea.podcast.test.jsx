import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useAnalyzerStore, initialState } from '../../../stores/analyzerStore.js';

vi.mock('../../../components/feedback/FeedbackPanel.jsx', () => ({ default: () => null }));
import MainArea from '../../../components/shell/MainArea.jsx';

const entry = (id, arxivId) => ({
  id,
  date: '2026-12-25',
  briefing: { executiveSummary: 'Lede.', themes: [], papers: [{ arxivId, title: 'T', score: 9 }] },
  pipelineArchive: { finalRanking: [{ id: arxivId, title: 'T', finalScore: 9 }] },
});

const requests = [];
beforeEach(() => {
  useAnalyzerStore.setState(initialState());
  requests.length = 0;
  vi.stubGlobal('fetch', async (url, init) => {
    requests.push({ url, body: init?.body && JSON.parse(init.body) });
    return Response.json({ episode: null, held: null, sources: [] });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('MainArea: the podcast card', () => {
  it('works on the briefing in view, not on the newest one', async () => {
    render(
      <MainArea
        activeView="briefing:older"
        selectedEntry={entry('older', '2612.00001')}
        selectedStatus="loaded"
        currentBriefing={entry('newest', '2612.00002')}
        processing={{ isRunning: false }}
      />
    );
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'Send to Gemini Notebook' }));
    await act(async () => {});
    const { body } = requests.find((r) => r.url === '/api/send-to-notebook');
    expect(body.papers.map((p) => p.arxivId)).toEqual(['2612.00001']);
  });
});
