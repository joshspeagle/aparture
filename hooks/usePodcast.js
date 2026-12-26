// Actions and state behind the Podcast card: make an episode, voice a script
// that was held for the reader, or send or download Gemini Notebook's files.

import { useCallback, useEffect, useState } from 'react';
import {
  formatAuthorsForPrompt,
  mapFinalRankingToBriefingPapers,
} from '../lib/analyzer/briefingClient.js';
import { downloadBlob } from '../lib/analyzer/exportReport.js';
import { resolvePodcastLength } from '../lib/notebooklm/podcastLength.js';
import { isTestRunEntry } from '../lib/briefing/buildIndexEntry.js';
import { safeSetItem } from '../lib/persistence/safeStorage.js';
import {
  heldReason,
  loadEpisode,
  prepareEpisode,
  send,
  voiceEpisode,
} from '../lib/podcast/episodeClient.js';
import { notesForScope } from '../lib/profile/editorialNotes.js';
import { useAnalyzerStore } from '../stores/analyzerStore.js';
import { providerKeyForModel } from '../utils/models.js';
import {
  DEFAULT_SPEECH_MODEL_ID,
  DEFAULT_VOICES,
  SPEECH_MODELS,
  SPEECH_VOICES,
} from '../utils/speechModels.js';

const SETTINGS_KEY = 'aparture-podcast-voices';
const DEFAULT_SETTINGS = { ...DEFAULT_VOICES, speechModel: DEFAULT_SPEECH_MODEL_ID };

function readSettings() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(SETTINGS_KEY)) ?? {};
    return {
      A: SPEECH_VOICES.includes(saved.A) ? saved.A : DEFAULT_SETTINGS.A,
      B: SPEECH_VOICES.includes(saved.B) ? saved.B : DEFAULT_SETTINGS.B,
      speechModel: SPEECH_MODELS[saved.speechModel]
        ? saved.speechModel
        : DEFAULT_SETTINGS.speechModel,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** The chosen voices and speech model, remembered in this browser. */
export function useVoiceSettings() {
  const [settings, setSettings] = useState(readSettings);
  const update = useCallback((patch) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      safeSetItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  return [settings, update];
}

/**
 * The papers that this briefing covers, in its order, with their analyses.
 * They come from the entry's own archive: the session's results can belong to
 * a newer run than the briefing on screen.
 */
export function papersOfBriefing(entry) {
  const ranked = entry.pipelineArchive?.finalRanking ?? [];
  const byId = new Map(ranked.map((p) => [p.arxivId ?? p.id, p]));
  return (entry.briefing.papers ?? []).map((p) => byId.get(p.arxivId)).filter(Boolean);
}

// The paragraph on relevance gives the paper's score, and the hosts could say
// it. They can't show the key figure.
const forTheHosts = (paper) => ({
  ...paper,
  deepAnalysis: paper.deepAnalysis && {
    ...paper.deepAnalysis,
    relevanceAssessment: undefined,
    keyFigure: undefined,
  },
});

const NOTHING = { episode: null, held: null };

export function usePodcast(entry) {
  const briefingId = entry.id;
  const password = useAnalyzerStore((s) => s.password);
  const podcast = useAnalyzerStore((s) => s.podcast);
  const patch = useAnalyzerStore((s) => s.patchPodcast);
  // The result carries the id it was for, so another briefing's episode is
  // never shown while this one's loads.
  const [loaded, setLoaded] = useState({ id: null, ...NOTHING });

  // Load on arrival, and again whenever work on a briefing starts or ends. A
  // reply that arrives after the reader has moved on is dropped.
  useEffect(() => {
    let stale = false;
    loadEpisode(briefingId, password)
      .then((saved) => {
        if (!stale) setLoaded({ id: briefingId, ...saved });
      })
      .catch((err) => console.warn('[podcast] could not load the episode:', err.message));
    return () => {
      stale = true;
    };
  }, [briefingId, password, podcast.busyId]);

  // `work` may return a line to leave on the card once it is done.
  const run = async (work) => {
    if (useAnalyzerStore.getState().podcast.busyId !== null) return;
    patch({ busyId: briefingId, status: '', error: null, done: null });
    try {
      const message = await work((status) => patch({ status }));
      if (message) patch({ done: { briefingId, message } });
    } catch (err) {
      console.error('[podcast] failed:', err);
      patch({ error: { briefingId, message: err.message } });
    } finally {
      patch({ busyId: null, status: '' });
    }
  };

  // Read at click time, so the card doesn't follow every store update.
  const inputs = () => {
    const { notebookLM, reactContext } = useAnalyzerStore.getState();
    const papers = papersOfBriefing(entry).map(forTheHosts);
    return {
      // As the prompts take them, with the reader's feedback. The hosts name
      // papers by their authors.
      papers: mapFinalRankingToBriefingPapers(papers, reactContext.feedback?.events ?? [], {
        includeTestFeedback: isTestRunEntry(entry),
      }).map((p, i) => ({ ...p, authors: formatAuthorsForPrompt(papers[i].authors) })),
      length: resolvePodcastLength(notebookLM.podcastDuration),
      model: notebookLM.notebookLMModel,
      profile: reactContext.profile?.content,
      podcastNotes: notesForScope(reactContext.profile?.notes, 'podcast').map((n) => n.text),
    };
  };

  const voice = (prepared, { speechModel, ...voices }, onStatus) =>
    voiceEpisode({
      episodeId: briefingId,
      prepared,
      voices,
      speechModel,
      password,
      onStatus,
    });

  const makeEpisode = (settings) =>
    run(async (onStatus) => {
      const prepared = await prepareEpisode({
        ...inputs(),
        episodeId: briefingId,
        briefing: entry.briefing,
        speechModel: settings.speechModel,
        date: entry.date,
        password,
        onStatus,
      });
      if (!heldReason(prepared)) await voice(prepared, settings, onStatus);
    });

  const mine = (item) => (item?.briefingId === briefingId ? item : null);
  const { episode, held } = loaded.id === briefingId ? loaded : NOTHING;

  const voiceHeld = (settings) => run((onStatus) => voice(held, settings, onStatus));

  // Both notebook routes build the same files from the same request.
  const requestFiles = (url) => {
    const { papers, length, model, profile, podcastNotes } = inputs();
    return send(
      url,
      {
        briefing: entry.briefing,
        papers,
        profile,
        podcastDuration: length,
        podcastNotes,
        notebookLMModel: model,
        date: entry.date,
        password,
      },
      { provider: providerKeyForModel(model) }
    );
  };

  const sendToNotebook = () =>
    run(async (onStatus) => {
      patch({ sent: null });
      onStatus('Planning the episode and adding the files to Gemini Notebook…');
      const response = await requestFiles('/api/send-to-notebook');
      patch({ sent: { briefingId, ...(await response.json()) } });
    });

  const downloadBundle = () =>
    run(async (onStatus) => {
      onStatus('Planning the episode and building the bundle…');
      const response = await requestFiles('/api/generate-notebooklm');
      const filename = `aparture-notebooklm-${entry.date}.zip`;
      downloadBlob(await response.blob(), filename, 'application/zip');
      const checkError = response.headers.get('X-Aparture-Check-Error');
      return checkError
        ? `Downloaded ${filename}. The plan of the episode, discussion-guide.md, was not checked against the papers (${decodeURIComponent(checkError)}). Read it before you upload it.`
        : `Downloaded ${filename}.`;
    });

  const busy = podcast.busyId !== null;
  let status = mine(podcast.done)?.message ?? '';
  if (busy) {
    status =
      podcast.busyId === briefingId ? podcast.status : 'Working on another briefing’s podcast…';
  }
  return {
    episode,
    held,
    busy,
    status,
    error: mine(podcast.error)?.message ?? null,
    sent: mine(podcast.sent),
    makeEpisode,
    voiceHeld,
    sendToNotebook,
    downloadBundle,
  };
}
