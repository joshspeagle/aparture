import { useCallback, useEffect } from 'react';
import { safeSetItem } from '../lib/persistence/safeStorage.js';
import { getJson } from '../lib/requestJson.js';
import { initialState, useAppStore } from '../stores/appStore.js';

const PASSWORD_KEY = 'aparture-password';
const OLD_STATE_KEY = 'arxivAnalyzerState'; // The app before 2026-12 kept it in there.

function readOldState() {
  try {
    return JSON.parse(window.localStorage.getItem(OLD_STATE_KEY)) ?? {};
  } catch {
    return {};
  }
}

const readSaved = () => window.localStorage.getItem(PASSWORD_KEY) ?? readOldState().password;

function save(password) {
  const { password: old, ...state } = readOldState();
  // Without room for it, the reader logs in again on the next visit.
  if (safeSetItem(PASSWORD_KEY, password) && old) {
    safeSetItem(OLD_STATE_KEY, JSON.stringify(state));
  }
}

/**
 * The access password of this browser. The server checks it by answering which
 * models the reader named in .env.local, which the menus need anyway.
 *
 * @returns {{password: string, isReady: boolean, login: (password: string) => Promise<void>,
 *   logout: () => void}}  `password` is empty until it was accepted, and `isReady` is
 *   false while a saved one is being checked
 */
export function useSession() {
  const password = useAppStore((s) => s.password);
  const isReady = useAppStore((s) => s.isReady);

  const login = useCallback(async (given) => {
    const { models = [] } = await getJson('/api/named-models', given);
    save(given);
    useAppStore.setState({ password: given, namedModels: models });
  }, []);

  const logout = useCallback(() => {
    window.localStorage.removeItem(PASSWORD_KEY);
    useAppStore.getState().podcastController?.abort();
    useAppStore.setState({ ...initialState(), isReady: true });
  }, []);

  useEffect(() => {
    // Up to 5 MB of arXiv listings that the old app kept for its next run.
    window.localStorage.removeItem('aparture-arxiv-cache');
    const saved = readSaved();
    const check = saved ? login(saved).catch(() => {}) : Promise.resolve();
    check.then(() => useAppStore.setState({ isReady: true }));
  }, [login]);

  return { password, isReady, login, logout };
}
