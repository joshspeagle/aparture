import { useCallback, useEffect, useRef, useState } from 'react';

// React state kept in one localStorage key that several open tabs write.
// Every change starts from what storage holds at that moment, so a tab never
// writes back an old copy over what another tab saved.

/**
 * @template T an array, or a plain object
 * @param {{
 *   key: string,
 *   empty: T,
 *   load: (parsed: unknown) => T | null,  // null when the stored JSON is unusable
 *   save: (value: T) => void,             // writes the key, if the value fits
 * }} store  a module-level constant
 * @returns {[T, (change: (latest: T) => T) => void]}
 *   `change` returns its argument to leave the value as it is. It runs once,
 *   outside React's updaters, which StrictMode calls twice.
 */
export function useSharedStorage(store) {
  const [initial] = useState(() => {
    const raw = readRaw(store.key);
    return { raw, value: parse(store, raw) ?? store.empty };
  });
  const [value, setValue] = useState(initial.value);
  // This tab's value, and what storage held when this tab last read or wrote.
  const tabRef = useRef(initial);

  const pull = useCallback(() => {
    const raw = readRaw(store.key);
    // Every tab writes an empty value as such, so a missing key means that
    // storage was cleared, and this tab's copy is the one to keep.
    if (raw !== null && raw !== tabRef.current.raw) {
      const stored = parse(store, raw);
      if (stored !== null) tabRef.current = { raw, value: stored };
    }
    return tabRef.current.value;
  }, [store]);

  const update = useCallback(
    (change) => {
      const latest = pull();
      const next = change(latest);
      if (next !== latest) {
        store.save(next);
        tabRef.current = { raw: readRaw(store.key), value: next };
      }
      setValue(next);
    },
    [store, pull]
  );

  // Another tab wrote the key: show its change here too, so that a toggle
  // acts on what the reader sees.
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === store.key) setValue(pull());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [store, pull]);

  return [value, update];
}

function readRaw(key) {
  return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
}

function parse(store, raw) {
  if (!raw) return null;
  try {
    return store.load(JSON.parse(raw));
  } catch {
    return null;
  }
}
