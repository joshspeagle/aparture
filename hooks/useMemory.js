import { useCallback, useEffect, useState } from 'react';
import { getJson, postJson } from '../lib/requestJson.js';
import { useAppStore } from '../stores/appStore.js';

/**
 * The profile, the rules and the settings in the memory folder.
 *
 * @returns {{memory: object | null, error: string | null, isBusy: boolean,
 *   act: (body: object) => Promise<object | null>, readEarlier: (name: string) => Promise<string>}}
 *   `memory` is null until it has loaded. `act` sends an action and returns null when it
 *   was refused, and `error` then says why.
 */
export function useMemory() {
  const password = useAppStore((s) => s.password);
  const [memory, setMemory] = useState(null);
  const [error, setError] = useState(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    let isOver = false;
    getJson('/api/memory', password).then(
      (body) => !isOver && setMemory(body.memory),
      (err) => !isOver && setError(err.message)
    );
    return () => {
      isOver = true;
    };
  }, [password]);

  const act = useCallback(
    async (body) => {
      setIsBusy(true);
      setError(null);
      try {
        const answer = await postJson('/api/memory', password, body);
        setMemory(answer.memory);
        return answer;
      } catch (err) {
        setError(err.message);
        if (err.status === 409) {
          getJson('/api/memory', password).then(
            (fresh) => setMemory(fresh.memory),
            () => {}
          );
        }
        return null;
      } finally {
        setIsBusy(false);
      }
    },
    [password]
  );

  const readEarlier = useCallback(
    async (name) => (await getJson(`/api/memory?profile=${name}`, password)).text,
    [password]
  );

  return { memory, error, isBusy, act, readEarlier };
}
