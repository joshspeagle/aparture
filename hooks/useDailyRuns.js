import { useCallback, useEffect, useState } from 'react';
import { getJson, postJson } from '../lib/requestJson.js';
import { useAnalyzerStore } from '../stores/analyzerStore.js';

const POLL_MS = 3000;

/**
 * The daily runs on disk, which a tab, a command or a schedule can have started.
 * They are read again every few seconds, because a run can start without this tab.
 *
 * @returns {{runs: object[] | null, isReady: boolean, error: string | null,
 *   act: (body: object) => Promise<object | null>, view: (query: object) => Promise<object>}}
 *   `runs` is null until they have loaded, and `isReady` is false while the memory folder
 *   holds no profile. `act` sends an action and returns null when it was refused.
 */
export function useDailyRuns() {
  const password = useAnalyzerStore((s) => s.password);
  const [found, setFound] = useState({ runs: null, isReady: true });
  const [loadError, setLoadError] = useState(null);
  const [refusal, setRefusal] = useState(null);
  // An answer about the runs from before an action would hide what the action changed.
  const [actionCount, setActionCount] = useState(0);

  const view = useCallback(
    (query) => getJson(`/api/daily?${new URLSearchParams(query)}`, password),
    [password]
  );

  useEffect(() => {
    let isOver = false;
    let timer;
    const load = async () => {
      try {
        const body = await view({ view: 'runs' });
        if (isOver) return;
        setFound(body);
        setLoadError(null);
      } catch (err) {
        if (!isOver) setLoadError(err.message);
      }
      if (!isOver) timer = setTimeout(load, POLL_MS);
    };
    load();
    return () => {
      isOver = true;
      clearTimeout(timer);
    };
  }, [view, actionCount]);

  const act = useCallback(
    async (body) => {
      setRefusal(null);
      try {
        const answer = await postJson('/api/daily', password, body);
        if (answer.runs) setFound(answer);
        return answer;
      } catch (err) {
        setRefusal(err.message);
        return null;
      } finally {
        setActionCount((n) => n + 1);
      }
    },
    [password]
  );

  return { ...found, error: refusal ?? loadError, act, view };
}

/**
 * The papers to choose from or the page of one run.
 *
 * @param {(query: object) => Promise<object>} view  from `useDailyRuns`
 * @param {'choice' | 'page'} kind
 * @param {string} name  the run's
 * @returns {{body?: object, error?: string}}  empty until the answer is there
 */
export function useRunView(view, kind, name) {
  const [answer, setAnswer] = useState({});
  useEffect(() => {
    let isOver = false;
    view({ view: kind, name }).then(
      (body) => !isOver && setAnswer({ body }),
      (err) => !isOver && setAnswer({ error: err.message })
    );
    return () => {
      isOver = true;
    };
  }, [view, kind, name]);
  return answer;
}
