// Work that the reader or a paid run produced must not disappear without a
// word: briefings that fail to reach the disk or to load, half-written text,
// settings, and proposals. The real pages are rendered over a small in-memory
// stand-in for the server.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor, fireEvent, within } from '@testing-library/react';
import { useAnalyzerStore, initialState } from '../../../stores/analyzerStore.js';
import { localDateStr } from '../../../lib/dates.js';

vi.mock('../../../lib/analyzer/pipeline.js', () => ({
  createAnalysisPipeline: () => ({
    startProcessing: vi.fn(),
    runDryRunTest: vi.fn(),
    runMinimalTest: vi.fn(),
    generateNotebookLM: vi.fn(),
    skipRemainingGates: vi.fn(),
  }),
}));

import App from '../../../components/shell/App.jsx';

const respond = (status, body) => ({
  ok: status < 400,
  status,
  json: async () => body,
});

// files, sessions: id → entry on disk. fail: status returned for every request to
// /api/briefings, or null. requests: "METHOD url" of each request made.
let server;

const makeEntry = (id, date, summary) => ({
  id,
  date,
  timestamp: new Date(`${date}T12:00:00Z`).getTime(),
  archived: false,
  briefing: {
    executiveSummary: summary,
    themes: [{ title: 'Theme', argument: 'Argument', paperIds: ['2612.00001'] }],
    papers: [{ arxivId: '2612.00001', title: 'Paper one', score: 8 }],
  },
  generationMetadata: { testMode: false },
});

const SCORED = {
  id: 'a',
  title: 'Scored',
  authors: ['A'],
  published: '2026-12-24',
  abstract: '',
  relevanceScore: 5,
};

const store = () => useAnalyzerStore.getState();
const seenIndex = () => JSON.parse(localStorage.getItem('aparture-seen-papers-index') ?? '{}');
const ready = () => waitFor(() => expect(store().reactContext.seenPapersReady).toBe(true));

beforeEach(() => {
  window.localStorage.clear();
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  useAnalyzerStore.setState(initialState());
  useAnalyzerStore.setState({ isAuthenticated: true, password: 'pw' });
  server = { files: {}, sessions: {}, fail: null, requests: [] };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(global, 'fetch').mockImplementation(async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = String(url);
    server.requests.push(`${method} ${path}`);
    if (path === '/api/suggest-profile') {
      return respond(200, {
        changes: [],
        noteChanges: [
          {
            id: 'n1',
            rationale: 'A pattern.',
            action: 'add',
            noteId: null,
            scope: 'writing',
            text: 'Lead with methods.',
          },
        ],
      });
    }
    if (path === '/api/sessions') {
      const { entry } = JSON.parse(init.body);
      server.sessions[entry.id] = entry;
    }
    if (path.startsWith('/api/sessions/')) {
      const session = server.sessions[path.split('/').pop()];
      return session ? respond(200, session) : respond(404, {});
    }
    if (!path.startsWith('/api/briefings')) return respond(200, {});
    if (path.endsWith('?index=1')) return respond(200, { entries: Object.values(server.files) });
    if (path === '/api/briefings' && method === 'GET') {
      return respond(200, { ids: Object.keys(server.files) });
    }
    if (server.fail) return respond(server.fail, { error: 'disk trouble' });
    if (method === 'POST') {
      const { entry } = JSON.parse(init.body);
      server.files[entry.id] = entry;
      return respond(200, { id: entry.id });
    }
    const id = path.split('/').pop();
    if (method === 'DELETE') delete server.files[id];
    return server.files[id] ? respond(200, server.files[id]) : respond(404, { error: 'Not found' });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  useAnalyzerStore.setState(initialState());
});

async function saveBriefing(summary, { arxivId = '2612.00001', through = '2026-12-24' } = {}) {
  let id;
  await act(async () => {
    id = await store().reactContext.saveBriefing(
      localDateStr(),
      { executiveSummary: summary, themes: [], papers: [{ arxivId, title: 'Paper one' }] },
      { testMode: false, coverage: { through } }
    );
  });
  return id;
}

const openInSidebar = (index) => {
  const labels = screen
    .getAllByRole('button')
    .filter((b) => /·/.test(b.textContent) && !b.getAttribute('aria-label'));
  fireEvent.click(labels[index]);
};
const goTo = (name) => fireEvent.click(screen.getByRole('button', { name }));

describe('a briefing that cannot be written to disk', () => {
  it('is announced, stays readable after the next briefing, and counts as seen once saved', async () => {
    render(<App />);
    await ready();
    server.fail = 500;
    await saveBriefing('First unsaved text');
    const notice = await screen.findByText(/is not saved to disk/);
    expect(notice).toHaveTextContent('HTTP 500: disk trouble');
    expect(seenIndex()['2612.00001']).toBeUndefined();
    expect(seenIndex()._coveredThrough).toBeUndefined();

    // The next briefing takes the one "current" slot.
    server.fail = null;
    await saveBriefing('Second text', { arxivId: '2612.00002', through: '2026-12-23' });
    expect(Object.keys(server.files)).toHaveLength(1);
    openInSidebar(1);
    expect(await screen.findByText('First unsaved text')).toBeInTheDocument();
    expect(seenIndex()['2612.00001']).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText(/not saved to disk/)).not.toBeInTheDocument());
    expect(Object.keys(server.files)).toHaveLength(2);
    expect(seenIndex()['2612.00001']).toBe(localDateStr());
    expect(seenIndex()._coveredThrough).toBe('2026-12-24');
  });

  it('is tried again after a reload', async () => {
    const { unmount } = render(<App />);
    await ready();
    server.fail = 500;
    await saveBriefing('Text to keep');
    unmount();

    server.fail = null;
    render(<App />);
    expect(screen.getByText(/is not saved to disk/)).toBeInTheDocument();
    await waitFor(() => expect(Object.keys(server.files)).toHaveLength(1), { timeout: 3000 });
    await waitFor(() => expect(seenIndex()['2612.00001']).toBeDefined());
    expect(screen.queryByText(/not saved to disk/)).not.toBeInTheDocument();
  });
});

describe('a briefing that cannot be loaded', () => {
  beforeEach(() => {
    server.files = {
      new: makeEntry('new', '2026-12-24', 'Newest text'),
      old: makeEntry('old', '2026-12-20', 'Older text'),
    };
  });

  it('offers another try after a server error, and never removal', async () => {
    render(<App />);
    await waitFor(() => expect(store().reactContext.briefingHistory).toHaveLength(2));
    server.fail = 500;
    openInSidebar(1);
    expect(await screen.findByText('This briefing could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('Remove from list')).not.toBeInTheDocument();
    server.fail = null;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Older text')).toBeInTheDocument();
  });

  it('removal of a missing briefing changes the list and sends no DELETE', async () => {
    render(<App />);
    await waitFor(() => expect(store().reactContext.briefingHistory).toHaveLength(2));
    delete server.files.old;
    openInSidebar(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from list' }));
    expect(store().reactContext.briefingHistory.map((b) => b.id)).toEqual(['new']);
    expect(server.requests.filter((r) => r.startsWith('DELETE'))).toEqual([]);
  });

  it('a malformed file leaves the sidebar working', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<App />);
    await waitFor(() => expect(store().reactContext.briefingHistory).toHaveLength(2));
    server.files.old = { id: 'old', date: '2026-12-20', briefing: { executiveSummary: 42 } };
    openInSidebar(1);
    expect(await screen.findByText(/This page could not be displayed/)).toBeInTheDocument();
    openInSidebar(0);
    expect(await screen.findByText('Newest text')).toBeInTheDocument();
  });
});

describe('deleting the briefing that is open', () => {
  it('opens the next one, and the Welcome page after the last', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    server.files = {
      new: makeEntry('new', '2026-12-24', 'Newest text'),
      mid: makeEntry('mid', '2026-12-22', 'Middle text'),
      hidden: { ...makeEntry('hidden', '2026-12-21', 'Archived text'), archived: true },
      old: makeEntry('old', '2026-12-20', 'Older text'),
    };
    render(<App />);
    await waitFor(() => expect(store().reactContext.briefingHistory).toHaveLength(4));
    const deleteListed = (index) =>
      fireEvent.click(screen.getAllByRole('button', { name: /^Delete / })[index]);
    openInSidebar(1);
    await screen.findByText('Middle text');
    deleteListed(1);
    expect(await screen.findByText('Older text')).toBeInTheDocument();
    deleteListed(1);
    expect(await screen.findByText('Newest text')).toBeInTheDocument();
    deleteListed(0);
    expect(await screen.findByRole('heading', { name: /^Welcome to/ })).toBeInTheDocument();
  });

  it('deleting another one leaves the page open', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    server.files = {
      new: makeEntry('new', '2026-12-24', 'Newest text'),
      old: makeEntry('old', '2026-12-20', 'Older text'),
    };
    render(<App />);
    await waitFor(() => expect(store().reactContext.briefingHistory).toHaveLength(2));
    openInSidebar(1);
    await screen.findByText('Older text');
    fireEvent.click(screen.getAllByRole('button', { name: /^Delete / })[0]);
    expect(screen.getByText('Older text')).toBeInTheDocument();
  });
});

describe('the "seen" badge of a briefing card', () => {
  it('marks a paper of an earlier briefing, and none of its own', async () => {
    server.files = { old: makeEntry('old', '2026-12-20', 'Older text') };
    render(<App />);
    await ready();
    await saveBriefing('Repeats the older paper');
    await screen.findByText('Repeats the older paper');
    expect(await screen.findByText('seen 2026-12-20')).toBeInTheDocument();

    await saveBriefing('Holds a new paper', { arxivId: '2612.00009' });
    await screen.findByRole('button', { name: 'Open briefing' }).then(fireEvent.click);
    await screen.findByText('Holds a new paper');
    await waitFor(() => expect(seenIndex()['2612.00009']).toBe(localDateStr()));
    expect(screen.queryByText(/^seen /)).not.toBeInTheDocument();
  });
});

describe('text that is still being written', () => {
  it('a finished briefing leaves other pages open and links to itself', async () => {
    render(<App />);
    await ready();
    await saveBriefing('Yesterday');
    await screen.findByText('Yesterday');
    fireEvent.click(screen.getByRole('button', { name: 'add comment' }));
    fireEvent.change(screen.getByLabelText('Comment on this paper'), {
      target: { value: 'Half a thought' },
    });
    fireEvent.click(screen.getByRole('button', { name: /feedback on this run/ }));
    fireEvent.change(screen.getByLabelText('Feedback on this run'), {
      target: { value: 'Half a note' },
    });

    await saveBriefing('Today');
    expect(screen.getByLabelText('Comment on this paper')).toHaveValue('Half a thought');
    expect(screen.getByLabelText('Feedback on this run')).toHaveValue('Half a note');
    goTo('Open briefing');
    expect(await screen.findByText('Today')).toBeInTheDocument();
    expect(screen.queryByText('Your new briefing is ready.')).not.toBeInTheDocument();
  });

  it('the first briefing does not replace a page that the reader chose', async () => {
    render(<App />);
    await ready();
    goTo('Profile');
    await saveBriefing('Text');
    expect(screen.getByRole('textbox', { name: 'Research profile' })).toBeInTheDocument();
    expect(screen.getByText('Your new briefing is ready.')).toBeInTheDocument();
  });

  it('a comment on the Pipeline page survives, wherever the focus is', async () => {
    render(<App />);
    await ready();
    goTo('Pipeline');
    act(() => {
      store().setFilterResults({ total: 1, yes: [{ id: 'a', title: 'A' }], maybe: [], no: [] });
    });
    fireEvent.click(screen.getByRole('button', { name: /add comment/ }));
    const box = () => screen.getByLabelText('Comment on this paper');
    fireEvent.change(box(), { target: { value: 'Half a thought' } });
    expect(box()).not.toHaveFocus();

    await saveBriefing('Text');
    expect(box()).toHaveValue('Half a thought');
    expect(screen.getByText('Your new briefing is ready.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await saveBriefing('Next text');
    expect(await screen.findByText('Next text')).toBeInTheDocument();
  });

  it('unsaved profile text blocks proposals, suggestions and Revert', async () => {
    localStorage.setItem(
      'aparture-auto-proposals',
      JSON.stringify({
        pending: {
          response: { changes: [], noteChanges: [{ id: 'note:1', rationale: 'r' }] },
          sentEvents: [],
        },
        evaluatedIds: [],
      })
    );
    render(<App />);
    await ready();
    await saveBriefing('Text');
    goTo('Profile');
    const editor = () => screen.getByRole('textbox', { name: 'Research profile' });
    fireEvent.change(editor(), { target: { value: 'saved text' } });
    goTo('Save changes');
    fireEvent.click(screen.getByRole('button', { name: /^History/ }));
    const revert = () => screen.getByRole('button', { name: /Revert to the text before/ });
    expect(revert()).toBeEnabled();

    fireEvent.change(editor(), { target: { value: 'a long unsaved paragraph' } });
    expect(revert()).toBeDisabled();
    openInSidebar(0);
    expect(await screen.findByRole('button', { name: 'Review proposals' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Suggest improvements/ })).toBeDisabled();
    expect(screen.getAllByText(/Save or discard the unsaved text/)).toHaveLength(2);
    goTo('Profile');
    expect(editor()).toHaveValue('a long unsaved paragraph');
  });
});

describe('paid proposals', () => {
  it('survive closing the dialog, and reopening does not ask the model again', async () => {
    render(<App />);
    await ready();
    goTo('Profile');
    goTo('Suggest improvements →');
    goTo('Generate suggestion');
    const note = /Lead with methods/;
    await within(await screen.findByRole('dialog')).findByText(note);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    goTo('Suggest improvements →');
    expect(within(screen.getByRole('dialog')).getByText(note)).toBeInTheDocument();
    expect(server.requests.filter((r) => r === 'POST /api/suggest-profile')).toHaveLength(1);

    goTo(/^Apply 1 of 1/);
    expect(store().reactContext.profile.notes.map((n) => n.text)).toEqual(['Lead with methods.']);
    goTo('Suggest improvements →');
    expect(screen.getByRole('button', { name: 'Generate suggestion' })).toBeInTheDocument();
  });
});

describe('the results of a finished run', () => {
  const read = { ...SCORED, finalScore: 8, deepAnalysis: { summary: 'What the PDF says.' } };
  const unread = { ...SCORED, id: 'b', title: 'Unread', finalScore: 5, deepAnalysis: null };

  it('keep their summaries and feedback buttons after a reload', async () => {
    server.sessions.s1 = { id: 's1', results: { allPapers: [read, unread], scoredPapers: [] } };
    localStorage.setItem(
      'arxivAnalyzerState',
      JSON.stringify({ sessionId: 's1', password: 'pw', results: { finalRanking: [read, unread] } })
    );
    render(<App />);
    await ready();
    goTo('Pipeline');
    expect(screen.getByText('What the PDF says.')).toBeInTheDocument();
    // The paper whose PDF could not be read takes feedback too.
    expect(screen.getByText(/The PDF was not read/)).toBeInTheDocument();
    expect(screen.getAllByTitle('Star this paper')).toHaveLength(2);
    expect(await screen.findByText('2 papers fetched')).toBeInTheDocument();
    expect(screen.getByText('1 paper analyzed')).toBeInTheDocument();
    // These results predate run IDs, so nothing says whether a briefing exists.
    expect(screen.getByText('Run finished')).toBeInTheDocument();
  });
});

describe('the errors and the log of a run', () => {
  const stored = () => JSON.parse(localStorage.getItem('arxivAnalyzerState'));
  const reload = async (unmount) => {
    unmount();
    useAnalyzerStore.setState(initialState());
    const shown = [];
    const observer = new window.MutationObserver(() => {
      shown.push(document.querySelector('.shell-notices')?.textContent);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    const view = render(<App />);
    await ready();
    observer.disconnect();
    // Not even for one render, because a screen reader would speak it.
    expect(shown.filter(Boolean)).toEqual([]);
    return view;
  };
  const pipelineLine = () => screen.queryByText(/^The Pipeline page shows/);

  it('come back after a reload without a notice, and later ones raise it', async () => {
    const { unmount } = render(<App />);
    await ready();
    act(() => {
      store().setResults({ scoredPapers: [SCORED], finalRanking: [SCORED] });
      store().addStatus('Scoring complete');
      store().addError('Failed to analyze paper "Scored"');
      store().addRefusal({ stage: 'pdf', scope: 'Declined paper' });
      store().addSkippedDueToRecaptcha({ id: 'b', arxivId: 'b', title: 'Skipped paper' });
    });
    expect(pipelineLine()).toBeInTheDocument();
    await waitFor(() => expect(stored()?.runLog?.errors).toHaveLength(1));

    await reload(unmount);
    goTo('Pipeline');
    expect(screen.getByText(/Scoring complete$/)).toBeInTheDocument();
    expect(screen.getByText(/Failed to analyze paper "Scored"$/)).toBeInTheDocument();
    expect(screen.getByText(/Declined paper$/)).toBeInTheDocument();
    expect(screen.getByText('1 paper skipped deep analysis')).toBeInTheDocument();
    goTo('Settings');
    expect(pipelineLine()).toBeNull();

    act(() => store().addError('A later one'));
    expect(pipelineLine()).toBeInTheDocument();
  });

  it('that a reload brought back are not named after the next briefing', async () => {
    const { unmount } = render(<App />);
    await ready();
    act(() => store().addError('An old one'));
    await waitFor(() => expect(stored()?.runLog?.errors).toHaveLength(1));
    await reload(unmount);
    goTo('Pipeline');
    await saveBriefing('Text');
    await screen.findByText('Text');
    expect(pipelineLine()).toBeNull();

    // A new run empties the lists, and then its own errors count.
    act(() => store().setProcessing({ errors: [] }));
    act(() => store().addError('From the new run'));
    expect(pipelineLine()).toHaveTextContent('The Pipeline page shows an error.');
  });

  it('a briefing error stays on its card, and trying again takes it off the list', async () => {
    const { unmount } = render(<App />);
    await ready();
    act(() => {
      store().setResults({ finalRanking: [SCORED] });
      store().setSynthesisError('The briefing was not written.');
      store().addError('The briefing was not written.');
    });
    await waitFor(() => expect(stored()?.runLog?.errors).toHaveLength(1));
    await reload(unmount);
    goTo('Pipeline');
    expect(screen.getByText('Error: The briefing was not written.')).toBeInTheDocument();
    const rest = global.fetch.getMockImplementation();
    const briefing = { executiveSummary: 'Second try', themes: [], papers: [] };
    global.fetch.mockImplementation((url, init) =>
      url === '/api/synthesize' ? Promise.resolve(respond(200, { briefing })) : rest(url, init)
    );
    goTo('Generate Briefing');
    await screen.findByText('Second try');
    expect(store().processing.errors).not.toContainEqual(
      expect.stringMatching(/The briefing was not written\.$/)
    );
  });

  it('go with Clear results, also after a reload', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { unmount } = render(<App />);
    await ready();
    act(() => {
      store().setResults({ scoredPapers: [SCORED] });
      store().addError('An old one');
      store().addRefusal({ stage: 'pdf', scope: 'Declined paper' });
    });
    await waitFor(() => expect(stored()?.runLog?.errors).toHaveLength(1));
    goTo('Pipeline');
    goTo('Clear results');
    await waitFor(() => expect(stored().runLog.errors).toEqual([]));
    await reload(unmount);
    expect(store().processing.errors).toEqual([]);
    expect(store().refusals).toEqual([]);
  });
});

describe('settings and results', () => {
  const stored = () => JSON.parse(localStorage.getItem('arxivAnalyzerState'));

  beforeEach(() => {
    localStorage.setItem(
      'arxivAnalyzerState',
      JSON.stringify({ config: { version: 11, maxDeepAnalysis: 12 }, password: 'pw' })
    );
  });

  it('logging out before any run removes the password and keeps the settings', async () => {
    render(<App />);
    await ready();
    goTo('Settings');
    goTo('Logout');
    expect(stored().password).toBe('');
    expect(stored().config.maxDeepAnalysis).toBe(12);
  });

  it('clearing the results asks first, keeps the settings and lasts through a reload', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { unmount } = render(<App />);
    await ready();
    act(() => store().setResults({ scoredPapers: [SCORED] }));
    await waitFor(() => expect(Object.keys(server.sessions)).toHaveLength(1));
    const { sessionId } = stored();
    goTo('Pipeline');
    goTo('Clear results');
    expect(store().results.scoredPapers).toHaveLength(1);
    confirm.mockReturnValue(true);
    goTo('Clear results');
    expect(store().results.scoredPapers).toHaveLength(0);
    expect(stored().config.maxDeepAnalysis).toBe(12);

    await waitFor(() => expect(stored().sessionId).not.toBe(sessionId));
    unmount();
    useAnalyzerStore.setState(initialState());
    render(<App />);
    await ready();
    await waitFor(() =>
      expect(server.requests).toContain(`GET /api/sessions/${stored().sessionId}`)
    );
    expect(store().results.scoredPapers).toHaveLength(0);
  });
});
