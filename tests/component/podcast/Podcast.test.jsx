import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import NotebookLMCard from '../../../components/notebooklm/NotebookLMCard.jsx';
import EpisodePlayer from '../../../components/podcast/EpisodePlayer.jsx';
import { useAnalyzerStore } from '../../../stores/analyzerStore.js';
import { DEFAULT_MODEL_ID } from '../../../utils/models.js';

const entry = {
  id: 'briefing-1',
  date: '2026-12-25',
  briefing: { executiveSummary: 'x', themes: [], papers: [{ arxivId: '2612.00001' }] },
  pipelineArchive: {
    finalRanking: [
      { id: '2612.00002', arxivId: '2612.00002', title: 'Left out of the briefing', finalScore: 9 },
      {
        id: '2612.00001',
        arxivId: '2612.00001',
        title: 'One',
        finalScore: 9,
        authors: ['A. Talts'],
        deepAnalysis: {
          summary: 'It works.',
          relevanceAssessment: 'Up from the original score of 8.5/10.',
          keyFigure: 'Figure 3',
        },
      },
    ],
  },
};
const words = ' word'.repeat(700);
const script = {
  title: 'One paper',
  chapters: [
    {
      title: 'The paper',
      paperIds: ['2612.00001'],
      turns: [{ speaker: 'A', text: `This is the paper [[2612.00001]].${words}` }],
    },
    {
      title: 'The end',
      paperIds: [],
      turns: [{ speaker: 'B', text: `<sigh> Good night.${words}` }],
    },
  ],
};
const held = {
  script,
  date: '2026-12-25',
  lengthNote: null,
  textModel: DEFAULT_MODEL_ID,
  check: { verdict: 'NO', flaggedClaims: [] },
  checkError: null,
};
const savedEpisode = {
  id: 'briefing-1',
  title: 'One paper',
  date: '2026-12-25',
  createdAt: '2026-12-25T12:00:00Z',
  seconds: 125,
  chapters: script.chapters.map((c, i) => ({ ...c, start: i * 62 })),
  speechModel: 'gemini-3.8-flash-tts',
  speechUsage: { tokensIn: 0, tokensOut: 0 },
  textModel: DEFAULT_MODEL_ID,
  textUsage: [{ tokensIn: 0, tokensOut: 0 }],
  check: { verdict: 'NO', flaggedClaims: [] },
};

let server;
let requests;
const initial = useAnalyzerStore.getState();
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(() => {
  window.localStorage.clear();
  requests = [];
  server = {
    saved: {}, // by briefing id: { episode, held }
    load: (id) => json({ episode: null, held: null, ...server.saved[id] }),
    keep: ({ prepared }) => {
      server.saved['briefing-1'] = { ...server.saved['briefing-1'], held: prepared };
      return json({ ok: true });
    },
    script: ({ step }) =>
      json({
        ...(step === 'plan' ? { plan: 'a plan' } : { script }),
        usage: [{ tokensIn: 1, tokensOut: 1 }],
      }),
    check: () => json({ verdict: 'NO', justification: 'fine', flaggedClaims: [] }),
    speech: ({ chapter }) => {
      const episode = chapter === script.chapters.length - 1 ? savedEpisode : null;
      if (episode) server.saved['briefing-1'] = { episode };
      return json({ episode });
    },
    notebook: () => json({ sources: [] }),
    bundle: () => new Response('zip'),
  };
  vi.stubGlobal('fetch', async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ url, body });
    if (url.startsWith('/api/episodes/')) {
      if (init.method === 'PUT') return server.keep(body);
      return url.endsWith('?audio=1') ? new Response('wav') : server.load(url.split('/').pop());
    }
    if (url === '/api/podcast-script') return server.script(body);
    if (url === '/api/check-briefing') return server.check(body);
    if (url === '/api/podcast-speech') return server.speech(body);
    if (url === '/api/send-to-notebook') return server.notebook(body);
    if (url === '/api/generate-notebooklm') return server.bundle();
    throw new Error(`unexpected request: ${url}`);
  });
  URL.createObjectURL = vi.fn(() => 'blob:episode');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  useAnalyzerStore.setState({
    ...initial,
    password: 'pw',
    results: {
      ...initial.results,
      finalRanking: [
        { id: '2612.00001', arxivId: '2612.00001', title: 'One, in a newer run', finalScore: 2 },
        { id: '2612.09999', arxivId: '2612.09999', title: 'From a newer run', finalScore: 9 },
      ],
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete URL.createObjectURL;
  delete URL.revokeObjectURL;
});

const card = (props) => (
  <NotebookLMCard
    podcastDuration="default"
    setPodcastDuration={() => {}}
    notebookLMModel={DEFAULT_MODEL_ID}
    setNotebookLMModel={() => {}}
    processing={{ isRunning: false }}
    entry={entry}
    {...props}
  />
);
async function renderCard(props) {
  const view = render(card(props));
  await act(async () => {});
  return view;
}
const button = (name) => screen.getByRole('button', { name });
const sent = (url) => requests.filter((r) => r.url === url).map((r) => r.body);

describe('the default route', () => {
  it('is the Gemini Notebook bundle, with Aparture’s own episode closed below it', async () => {
    await renderCard();
    const [notebook, own] = screen.getAllByRole('heading', { level: 3 });
    expect(notebook).toHaveTextContent('Made in Gemini Notebook');
    expect(own).toHaveTextContent('Made by Aparture');
    expect(own.closest('details')).not.toHaveAttribute('open');
    expect(own.closest('details')).toContainElement(button('Make episode'));
  });

  it('keeps an unfinished script in view', async () => {
    server.saved['briefing-1'] = { held };
    await renderCard();
    expect(
      (await screen.findByRole('button', { name: 'Voice this script' })).closest('details')
    ).toBeNull();
  });
});

describe('making an episode', () => {
  it('writes, checks, and voices every chapter, then plays the result', async () => {
    await renderCard();
    fireEvent.change(screen.getByRole('combobox', { name: 'Voice B' }), {
      target: { value: 'Puck' },
    });
    fireEvent.click(button('Make episode'));
    await screen.findByRole('heading', { name: 'One paper' });

    const [scriptRequest] = sent('/api/podcast-script');
    expect(scriptRequest.papers).toMatchObject([{ arxivId: '2612.00001', authors: ['A. Talts'] }]);
    expect(sent('/api/check-briefing')[0].papers).toEqual(scriptRequest.papers);
    expect(sent('/api/podcast-speech').map((b) => [b.chapter, b.voices.B, b.episodeId])).toEqual([
      [0, 'Puck', 'briefing-1'],
      [1, 'Puck', 'briefing-1'],
    ]);
    expect(await screen.findByRole('link', { name: /Download audio/ })).toHaveAttribute(
      'download',
      'aparture-podcast-2026-12-25.wav'
    );
    expect(screen.queryByRole('button', { name: 'Voice this script' })).toBeNull();
    expect(button('Make the episode again')).toBeEnabled();
    // The voice choice outlives the page.
    cleanup();
    await renderCard();
    expect(screen.getByRole('combobox', { name: 'Voice B' })).toHaveValue('Puck');
  });

  it('hands the voices to the reader’s own speech service', async () => {
    await renderCard();
    fireEvent.change(screen.getByRole('combobox', { name: 'Speech model' }), {
      target: { value: 'own-service' },
    });
    // Its voices are named on the server, and its price is unknown.
    expect(screen.queryByRole('combobox', { name: /Voice/ })).toBeNull();
    expect(screen.getByText(/speech service may charge/)).toBeInTheDocument();
    fireEvent.click(button('Make episode'));
    await screen.findByRole('heading', { name: 'One paper' });
    for (const url of ['/api/podcast-script', '/api/podcast-speech']) {
      expect(new Set(sent(url).map((b) => b.speechModel))).toEqual(new Set(['own-service']));
    }
  });

  it('offers ElevenLabs with its price, and leaves its voices to the server', async () => {
    await renderCard();
    fireEvent.change(screen.getByRole('combobox', { name: 'Speech model' }), {
      target: { value: 'eleven_v3' },
    });
    expect(screen.queryByRole('combobox', { name: /Voice/ })).toBeNull();
    expect(screen.getByText(/Both hosts are voiced together/)).toBeInTheDocument();
    expect(screen.queryByText(/one line at a time/)).toBeNull();
    expect(screen.getByText(/This episode would cost about \$1\./)).toBeInTheDocument();
    fireEvent.click(button('Make episode'));
    await screen.findByRole('heading', { name: 'One paper' });
    expect(sent('/api/podcast-speech')[0].speechModel).toBe('eleven_v3');
  });

  it('holds a script with unsupported claims until the reader asks for its voices', async () => {
    server.check = () =>
      json({
        verdict: 'YES',
        justification: 'bad',
        flaggedClaims: [
          { excerpt: 'a claim', paperArxivId: '2612.00001', concern: 'not in the paper' },
        ],
      });
    await renderCard();
    fireEvent.click(button('Make episode'));
    await screen.findByText(/claims in the script that the papers do not support/);
    expect(sent('/api/podcast-speech')).toHaveLength(0);
    expect(
      within(screen.getByRole('list', { name: 'Flagged claims' })).getByText(/a claim/)
    ).toBeInTheDocument();

    fireEvent.click(button('Voice this script'));
    await screen.findByRole('heading', { name: 'One paper' });
    expect(sent('/api/podcast-script').map((b) => b.step)).toEqual(['plan', 'script', 'edit']);
    expect(sent('/api/podcast-speech')).toHaveLength(2);
  });

  it('gives the writer the reader’s notes and feedback, and the check the script', async () => {
    useAnalyzerStore.setState((s) => ({
      reactContext: {
        ...s.reactContext,
        profile: {
          content: 'I study priors.',
          notes: [{ id: 'n1', scope: 'podcast', text: 'More on priors.' }],
        },
        feedback: {
          events: [{ id: 'f1', type: 'star', arxivId: '2612.00001', timestamp: 1 }],
        },
      },
    }));
    await renderCard();
    fireEvent.click(button('Make episode'));
    await screen.findByRole('heading', { name: 'One paper' });
    const [scriptRequest] = sent('/api/podcast-script');
    expect(scriptRequest.profile).toBe('I study priors.');
    expect(scriptRequest.podcastNotes).toEqual(['More on priors.']);
    expect(scriptRequest.papers[0].engagement).toMatchObject({ starred: true });
    expect(JSON.stringify(sent('/api/check-briefing')[0].briefing)).toContain('Good night.');
  });

  it('takes a model that is named in .env.local, and estimates no cost for it', async () => {
    const notebookLMModel = 'openrouter/lab/model';
    useAnalyzerStore.getState().setNotebookLMModel(notebookLMModel);
    await renderCard({ notebookLMModel });
    expect(screen.getByText(/There is no cost estimate/)).toBeInTheDocument();
    fireEvent.click(button('Make episode'));
    await screen.findByRole('heading', { name: 'One paper' });
    expect(sent('/api/check-briefing')[0].provider).toBe('openrouter');
  });

  it('starts once however often it is pressed, and locks the card meanwhile', async () => {
    let finish;
    server.script = () => new Promise((resolve) => (finish = resolve));
    await renderCard();
    const make = button('Make episode');
    act(() => {
      make.click();
      make.click();
    });
    await waitFor(() => expect(sent('/api/podcast-script')).toHaveLength(1));
    expect(screen.getByRole('status')).toHaveTextContent('Planning the episode');
    for (const b of screen.getAllByRole('button')) expect(b).toBeDisabled();
    finish(json({ error: 'stopped' }, 400));
    await screen.findByRole('alert');
    expect(sent('/api/podcast-script')).toHaveLength(1);
  });

  it('holds a script of the wrong length', async () => {
    useAnalyzerStore.setState((s) => ({
      notebookLM: { ...s.notebookLM, podcastDuration: 'long' },
    }));
    await renderCard();
    fireEvent.click(button('Make episode'));
    await screen.findByText(/not the length you chose: the script has 14\d\d words/);
    expect(sent('/api/podcast-speech')).toHaveLength(0);
  });

  it('holds a script that could not be checked', async () => {
    server.check = () => json({ error: 'overloaded' }, 400);
    await renderCard();
    fireEvent.click(button('Make episode'));
    await screen.findByText(/could not be checked against the papers/);
    expect(sent('/api/podcast-speech')).toHaveLength(0);
  });

  it('keeps the script when the voices fail, and says why', async () => {
    server.speech = () => json({ error: 'speech is down' }, 400);
    await renderCard();
    fireEvent.click(button('Make episode'));
    expect(await screen.findByRole('alert')).toHaveTextContent('speech is down');
    expect(await screen.findByText(/its voices are not finished/)).toBeInTheDocument();
    expect(button('Voice this script')).toBeEnabled();
  });

  it('is not offered for a dry run, or without all of the briefing’s papers', async () => {
    const { unmount } = await renderCard({
      entry: { ...entry, generationMetadata: { testMode: true } },
    });
    const refused = () => {
      expect(screen.queryByRole('button', { name: 'Make episode' })).toBeNull();
      expect(button('Send to Gemini Notebook')).toBeDisabled();
      expect(button('Generate podcast bundle')).toBeDisabled();
    };
    expect(screen.getByText(/came from a dry run/)).toBeInTheDocument();
    refused();
    unmount();

    // The session still holds a run with this paper, but not the briefing's own.
    await renderCard({ entry: { ...entry, pipelineArchive: undefined } });
    expect(screen.getByText(/saved without all of its papers/)).toBeInTheDocument();
    refused();
  });
});

describe('a saved episode', () => {
  it('jumps to a chapter and links the papers in its transcript', async () => {
    server.saved['briefing-1'] = { episode: savedEpisode };
    const play = vi
      .spyOn(window.HTMLMediaElement.prototype, 'play')
      .mockImplementation(async () => {});
    await renderCard();
    const chapter = await screen.findByRole('button', { name: 'Play from 1:02, The end' });
    await waitFor(() => expect(chapter).toBeEnabled());
    fireEvent.click(chapter);
    expect(screen.getByLabelText('One paper').currentTime).toBe(62);
    expect(play).toHaveBeenCalled();
    fireEvent.click(screen.getByText('Transcript'));
    expect(screen.queryByText(/<sigh>/)).toBeNull();
    expect(screen.getByRole('link', { name: /arXiv:2612.00001/ })).toHaveAttribute(
      'href',
      'https://arxiv.org/abs/2612.00001'
    );
  });

  it('starts afresh when the episode is made again', async () => {
    const loads = () => requests.filter((r) => r.url.endsWith('?audio=1')).length;
    const { rerender } = render(<EpisodePlayer episode={savedEpisode} />);
    const first = await screen.findByLabelText('One paper');
    rerender(<EpisodePlayer episode={{ ...savedEpisode, createdAt: '2026-12-26T12:00:00Z' }} />);
    expect(first).not.toBeInTheDocument();
    await screen.findByLabelText('One paper');
    expect(loads()).toBe(2);
  });

  it('says that the cost leaves out voices of unknown price', async () => {
    server.saved['briefing-1'] = { episode: { ...savedEpisode, speechModel: 'own-service' } };
    await renderCard();
    expect(await screen.findByText(/for the script/)).toBeInTheDocument();
  });

  it('offers an unfinished script', async () => {
    server.saved['briefing-1'] = { held };
    await renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Voice this script' }));
    await screen.findByRole('heading', { name: 'One paper' });
    expect(sent('/api/podcast-script')).toHaveLength(0);
  });

  it('never shows another briefing’s episode, even when its reply comes late', async () => {
    const other = { ...entry, id: 'briefing-2' };
    let answerFirst;
    const load = server.load;
    server.load = (id) =>
      id === 'briefing-1' ? new Promise((resolve) => (answerFirst = resolve)) : load(id);
    server.saved['briefing-2'] = { episode: { ...savedEpisode, id: 'briefing-2', title: 'Two' } };
    const { rerender } = await renderCard();
    rerender(card({ entry: other }));
    await screen.findByRole('heading', { name: 'Two' });
    await act(async () => answerFirst(json({ episode: savedEpisode, held: null })));
    expect(screen.getByRole('heading', { name: 'Two' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'One paper' })).toBeNull();
  });

  it('keeps one briefing’s error and progress off another', async () => {
    useAnalyzerStore.setState((s) => ({
      podcast: {
        ...s.podcast,
        busyId: 'briefing-2',
        status: 'Writing the script…',
        error: { briefingId: 'briefing-2', message: 'broken' },
      },
    }));
    server.saved['briefing-1'] = { episode: savedEpisode, held };
    await renderCard();
    await screen.findByRole('heading', { name: 'One paper' });
    expect(screen.queryByText('broken')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Working on another briefing');
    expect(screen.queryByRole('button', { name: 'Voice this script' })).toBeNull();
  });

  it('drops a recording that arrives after the reader has left', async () => {
    server.saved['briefing-1'] = { episode: savedEpisode };
    const { unmount } = await renderCard();
    await screen.findByRole('link', { name: /Download audio/ });
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:episode');
  });
});

describe('sending to Gemini Notebook', () => {
  it('lists what is left to do, and any file that was refused', async () => {
    server.notebook = () =>
      json({
        title: 'Aparture briefing, 2026-12-25',
        sources: [
          { file: 'briefing.md', state: 'ACTIVE', error: null },
          { file: 'papers/01.md', state: 'FAILED', error: 'too large' },
        ],
        focusPrompt: 'Talk about it.',
        notebookOption: 'Default',
      });
    await renderCard();
    fireEvent.click(button('Send to Gemini Notebook'));
    expect(await screen.findByText(/1 of 2 files are in the notebook/)).toBeInTheDocument();
    expect(screen.getByText('papers/01.md: too large')).toBeInTheDocument();
    expect(screen.getByText('Talk about it.')).toBeInTheDocument();
  });

  it('sends and downloads the briefing’s own papers, with the reader’s stars and profile', async () => {
    useAnalyzerStore.setState((s) => ({
      reactContext: {
        ...s.reactContext,
        profile: { content: 'I study priors.' },
        feedback: { events: [{ id: 'f1', type: 'star', arxivId: '2612.00001', timestamp: 1 }] },
      },
    }));
    let download;
    vi.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
      download = this.download;
    });
    await renderCard();
    fireEvent.click(button('Generate podcast bundle'));
    expect(await screen.findByText(/^Downloaded aparture-/)).toBeInTheDocument();
    expect(download).toBe('aparture-notebooklm-2026-12-25.zip');
    await waitFor(() => expect(button('Send to Gemini Notebook')).toBeEnabled());
    fireEvent.click(button('Send to Gemini Notebook'));
    await waitFor(() => expect(sent('/api/send-to-notebook')).toHaveLength(1));
    const [body] = sent('/api/send-to-notebook');
    expect(sent('/api/generate-notebooklm')).toEqual([body]);
    // The session's newer run has the same paper with another analysis.
    expect(body.papers).toEqual([
      expect.objectContaining({
        arxivId: '2612.00001',
        title: 'One',
        authors: ['A. Talts'],
        engagement: { starred: true, dismissed: false },
        // Without the paragraph that gives the score.
        fullReport: '## Summary\n\nIt works.',
      }),
    ]);
    expect(body.profile).toBe('I study priors.');
    await act(async () => {});
  });

  it('says when the plan in the ZIP was not checked', async () => {
    vi.spyOn(window.HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const headers = { 'X-Aparture-Check-Error': encodeURIComponent('the model’s reply was empty') };
    server.bundle = () => new Response('zip', { headers });
    await renderCard();
    fireEvent.click(button('Generate podcast bundle'));
    expect(
      await screen.findByText(/not checked against the papers \(the model’s reply was empty\)/)
    ).toBeInTheDocument();
  });

  it('shows the setup step when the Google sign-in is missing', async () => {
    server.notebook = () => json({ code: 'NOTEBOOK_SETUP', error: 'Run gcloud first.' }, 400);
    await renderCard();
    fireEvent.click(button('Send to Gemini Notebook'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Run gcloud first.');
  });
});
