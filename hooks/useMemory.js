import { useCallback, useEffect, useRef, useState } from 'react';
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
  const mountedRef = useRef(true);
  const versionRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    let isOver = false;
    getJson('/api/memory', password).then(
      (body) => !isOver && setMemory(body.memory),
      (err) => !isOver && setError(err.message)
    );
    return () => {
      isOver = true;
      mountedRef.current = false;
    };
  }, [password]);

  const act = useCallback(
    async (body) => {
      const version = ++versionRef.current;
      setIsBusy(true);
      setError(null);
      try {
        const answer = await postJson('/api/memory', password, body);
        if (mountedRef.current && version === versionRef.current) setMemory(answer.memory);
        return answer;
      } catch (err) {
        if (mountedRef.current) setError(err.message);
        if (err.status === 409) {
          if (err.body?.memory) {
            if (mountedRef.current && version === versionRef.current) setMemory(err.body.memory);
          } else {
            getJson('/api/memory', password).then(
              (fresh) => {
                if (mountedRef.current && version === versionRef.current) setMemory(fresh.memory);
              },
              () => {}
            );
          }
        }
        return null;
      } finally {
        if (mountedRef.current) setIsBusy(false);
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
