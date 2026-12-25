// Actions and state behind the Podcast card: make an episode, voice a script
// that was held for the reader, or send the files to Gemini Notebook.

import { useCallback, useEffect, useState } from 'react';
import { mapFinalRankingToBriefingPapers } from '../lib/analyzer/briefingClient.js';
import { resolvePodcastLength } from '../lib/notebooklm/podcastLength.js';
import { safeSetItem } from '../lib/persistence/safeStorage.js';
import {
  heldReason,
  loadEpisode,
  prepareEpisode,
  sendJson,
  voiceEpisode,
} from '../lib/podcast/episodeClient.js';
import { notesForScope } from '../lib/profile/editorialNotes.js';
import { useAnalyzerStore } from '../stores/analyzerStore.js';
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
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  useEffect(() => setSettings(readSettings()), []);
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
 * The run's papers that this briefing covers. The session can hold a newer
 * run than the briefing on screen, whose papers must not end up in it.
 */
export function papersOfBriefing(entry, finalRanking = []) {
  const ids = new Set((entry?.briefing?.papers ?? []).map((p) => p.arxivId));
  return finalRanking.filter((p) => ids.has(p.arxivId ?? p.id));
}

const NOTHING = { episode: null, held: null };

export function usePodcast(entry) {
  const briefingId = entry?.id;
  const password = useAnalyzerStore((s) => s.password);
  const podcast = useAnalyzerStore((s) => s.podcast);
  const patch = useAnalyzerStore((s) => s.patchPodcast);
  // The result carries the id it was for, so another briefing's episode is
  // never shown while this one's loads.
  const [loaded, setLoaded] = useState({ id: null, ...NOTHING });

  // Load on arrival, and again whenever work on a briefing starts or ends. A
  // reply that arrives after the reader has moved on is dropped.
  useEffect(() => {
    if (!briefingId) return undefined;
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

  const run = async (work) => {
    if (useAnalyzerStore.getState().podcast.busyId !== null) return;
    patch({ busyId: briefingId, status: '', error: null });
    try {
      await work((status) => patch({ status }));
    } catch (err) {
      console.error('[podcast] failed:', err);
      patch({ error: { briefingId, message: err.message } });
    } finally {
      patch({ busyId: null, status: '' });
    }
  };

  // Read at click time, so the card doesn't follow every store update.
  const inputs = () => {
    const { results, notebookLM, reactContext } = useAnalyzerStore.getState();
    return {
      ranked: papersOfBriefing(entry, results.finalRanking),
      length: resolvePodcastLength(notebookLM.podcastDuration),
      model: notebookLM.notebookLMModel,
      profile: reactContext.profile?.content,
      podcastNotes: notesForScope(reactContext.profile?.notes, 'podcast').map((n) => n.text),
      feedbackEvents: reactContext.feedback?.events ?? [],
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
      const { ranked, feedbackEvents, ...options } = inputs();
      const prepared = await prepareEpisode({
        ...options,
        episodeId: briefingId,
        briefing: entry.briefing,
        papers: mapFinalRankingToBriefingPapers(ranked, feedbackEvents),
        date: entry.date,
        password,
        onStatus,
      });
      if (!heldReason(prepared)) await voice(prepared, settings, onStatus);
    });

  const mine = (item) => (item?.briefingId === briefingId ? item : null);
  const { episode, held } = loaded.id === briefingId ? loaded : NOTHING;

  const voiceHeld = (settings) => run((onStatus) => voice(held, settings, onStatus));

  const sendToNotebook = () =>
    run(async (onStatus) => {
      patch({ sent: null });
      onStatus('Writing the discussion guide and adding the files to Gemini Notebook…');
      const { ranked, length, model, podcastNotes } = inputs();
      const sent = await sendJson('/api/send-to-notebook', {
        briefing: entry.briefing,
        papers: ranked,
        podcastDuration: length,
        podcastNotes,
        model,
        date: entry.date,
        password,
      });
      patch({ sent: { briefingId, ...sent } });
    });

  const busy = podcast.busyId !== null;
  return {
    episode,
    held,
    busy,
    status:
      busy && podcast.busyId !== briefingId
        ? 'Working on another briefing’s podcast…'
        : podcast.status,
    error: mine(podcast.error)?.message ?? null,
    sent: mine(podcast.sent),
    makeEpisode,
    voiceHeld,
    sendToNotebook,
  };
}
