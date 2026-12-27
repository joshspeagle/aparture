// Actions and state behind the Podcast card: make an episode, voice a script
// that was held for the reader, or send or download Gemini Notebook's files.

import { useCallback, useEffect, useRef, useState } from 'react';
import { downloadBlob } from '../lib/downloadBlob.js';
import { DEFAULT_PODCAST_LENGTH, resolvePodcastLength } from '../lib/notebooklm/podcastLength.js';
import { safeSetItem } from '../lib/persistence/safeStorage.js';
import {
  heldReason,
  loadEpisode,
  prepareEpisode,
  send,
  voiceEpisode,
} from '../lib/podcast/episodeClient.js';
import { useAppStore } from '../stores/appStore.js';
import { STAGE_MODELS, getModel, providerKeyForModel } from '../utils/models.js';
import {
  DEFAULT_SPEECH_MODEL_ID,
  DEFAULT_VOICES,
  SPEECH_MODELS,
  SPEECH_VOICES,
} from '../utils/speechModels.js';

const SETTINGS_KEY = 'aparture-podcast-voices';
const DEFAULT_SETTINGS = {
  ...DEFAULT_VOICES,
  speechModel: DEFAULT_SPEECH_MODEL_ID,
  length: DEFAULT_PODCAST_LENGTH,
  textModel: null, // Until the reader picks one, the model that writes the briefing.
};

function readSettings() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(SETTINGS_KEY)) ?? {};
    return {
      A: SPEECH_VOICES.includes(saved.A) ? saved.A : DEFAULT_SETTINGS.A,
      B: SPEECH_VOICES.includes(saved.B) ? saved.B : DEFAULT_SETTINGS.B,
      speechModel: SPEECH_MODELS[saved.speechModel]
        ? saved.speechModel
        : DEFAULT_SETTINGS.speechModel,
      length: resolvePodcastLength(saved.length ?? DEFAULT_SETTINGS.length),
      textModel: getModel(saved.textModel) ? saved.textModel : DEFAULT_SETTINGS.textModel,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/**
 * The chosen voices, length and models, remembered in this browser.
 *
 * @param {string | null} writingModel  writes the script until the reader picks another
 */
export function usePodcastSettings(writingModel) {
  const [settings, setSettings] = useState(readSettings);
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  const update = useCallback((patch) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    safeSetItem(SETTINGS_KEY, JSON.stringify(next));
    setSettings(next);
  }, []);
  const textModel = settings.textModel ?? writingModel ?? STAGE_MODELS.Google.writing;
  return [{ ...settings, textModel }, update];
}

const safeDecode = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const NOTHING = { episode: null, held: null };

/**
 * @param {Object} entry  what lib/daily/podcastInput.js returns for a briefing
 * @param {Object} settings  from `usePodcastSettings`
 */
export function usePodcast(entry, settings) {
  const briefingId = entry.id;
  const password = useAppStore((s) => s.password);
  const podcast = useAppStore((s) => s.podcast);
  const patch = useAppStore((s) => s.patchPodcast);
  // The result carries the id it was for, so another briefing's episode is
  // never shown while this one's loads.
  const [loaded, setLoaded] = useState({ id: null, ...NOTHING, error: null });

  // Load on arrival, and again whenever work on a briefing starts or ends. A
  // reply that arrives after the reader has moved on is dropped.
  useEffect(() => {
    let stale = false;
    loadEpisode(briefingId, password)
      .then((saved) => {
        if (!stale) setLoaded({ id: briefingId, ...saved, error: null });
      })
      .catch((err) => {
        console.warn('[podcast] could not load the episode:', err.message);
        if (!stale) {
          setLoaded({
            id: briefingId,
            ...NOTHING,
            error: `Could not load the episode (${err.message}).`,
          });
        }
      });
    return () => {
      stale = true;
    };
  }, [briefingId, password, podcast.busyId]);

  const cancel = useCallback(() => {
    useAppStore.getState().podcastController?.abort();
  }, []);

  // `work` may return a line to leave on the card once it is done.
  const run = async (work) => {
    if (useAppStore.getState().podcast.busyId !== null) return;
    const controller = new AbortController();
    const isCurrent = () => useAppStore.getState().podcastController === controller;
    const patchCurrent = (next) => {
      if (isCurrent()) patch(next);
    };
    useAppStore.setState({ podcastController: controller });
    patch({ busyId: briefingId, status: '', error: null, done: null });
    try {
      const message = await work(
        (status) => patchCurrent({ status }),
        controller.signal,
        patchCurrent
      );
      if (message && !controller.signal.aborted) patchCurrent({ done: { briefingId, message } });
    } catch (err) {
      if (controller.signal.aborted) {
        patchCurrent({ error: { briefingId, message: 'Cancelled.' } });
      } else {
        console.error('[podcast] failed:', err);
        patchCurrent({ error: { briefingId, message: err.message } });
      }
    } finally {
      if (isCurrent()) {
        useAppStore.setState({ podcastController: null });
        patch({ busyId: null, status: '' });
      }
    }
  };

  const inputs = {
    papers: entry.papers,
    length: settings.length,
    model: settings.textModel,
    profile: entry.profile,
    podcastNotes: entry.podcastNotes,
  };

  const voice = (prepared, onStatus, signal) =>
    voiceEpisode({
      episodeId: briefingId,
      prepared,
      voices: { A: settings.A, B: settings.B },
      speechModel: settings.speechModel,
      password,
      onStatus,
      signal,
    });

  const makeEpisode = () =>
    run(async (onStatus, signal) => {
      const prepared = await prepareEpisode({
        ...inputs,
        episodeId: briefingId,
        briefing: entry.briefing,
        speechModel: settings.speechModel,
        date: entry.date,
        password,
        onStatus,
        signal,
      });
      if (!heldReason(prepared)) await voice(prepared, onStatus, signal);
    });

  const mine = (item) => (item?.briefingId === briefingId ? item : null);
  const {
    episode,
    held,
    error: loadError,
  } = loaded.id === briefingId ? loaded : { ...NOTHING, error: null };

  const voiceHeld = () => run((onStatus, signal) => voice(held, onStatus, signal));

  // Both notebook routes build the same files from the same request.
  const requestFiles = (url, signal) => {
    const { papers, length, model, profile, podcastNotes } = inputs;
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
      { provider: providerKeyForModel(model), signal }
    );
  };

  const sendToNotebook = () =>
    run(async (onStatus, signal, patchCurrent) => {
      patchCurrent({ sent: null });
      onStatus('Planning the episode and adding the files to Gemini Notebook…');
      const response = await requestFiles('/api/send-to-notebook', signal);
      const sent = await response.json();
      if (!signal.aborted) patchCurrent({ sent: { briefingId, ...sent } });
    });

  const downloadBundle = () =>
    run(async (onStatus, signal) => {
      onStatus('Planning the episode and building the bundle…');
      const response = await requestFiles('/api/generate-notebooklm', signal);
      const filename = `aparture-notebooklm-${entry.date}.zip`;
      downloadBlob(await response.blob(), filename);
      const checkError = response.headers.get('X-Aparture-Check-Error');
      return checkError
        ? `Downloaded ${filename}. The plan of the episode, discussion-guide.md, was not checked against the papers (${safeDecode(checkError)}). Read it before you upload it.`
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
    mineBusy: podcast.busyId === briefingId,
    status,
    error: mine(podcast.error)?.message ?? loadError,
    sent: mine(podcast.sent),
    makeEpisode,
    voiceHeld,
    sendToNotebook,
    downloadBundle,
    cancel,
  };
}
