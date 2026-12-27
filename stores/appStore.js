// What several parts of the page share. The memory folder holds everything that lasts.

import { create } from 'zustand';

export const initialState = () => ({
  /** Empty until the server has accepted it. */
  password: '',
  /** Whether a password from an earlier visit has been checked. */
  isReady: false,
  /** Ids of the models named in .env.local, for the menus. */
  namedModels: [],
  /** What the reader has typed and not saved yet, by file: `{ text, before, isPicked, templateCategories? }`. */
  drafts: {},
  // Here and not in the card, so that leaving a briefing while its episode is being
  // made keeps the progress, and can't start a second one.
  podcast: {
    busyId: null, // id of the briefing being worked on
    status: '',
    error: null, // { briefingId, message }
    done: null, // { briefingId, message }: what the last work came to
    sent: null, // { briefingId, ...result }: the last notebook filled
  },
  podcastController: null,
});

export const useAppStore = create((set) => ({
  ...initialState(),
  patchPodcast: (patch) => set((state) => ({ podcast: { ...state.podcast, ...patch } })),
  setDraft: (file, draft) => set((state) => ({ drafts: { ...state.drafts, [file]: draft } })),
}));
