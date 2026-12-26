// Two open tabs share one localStorage. Each renderHook below is one tab;
// jsdom, like a browser, sends no storage event to the tab that wrote.

import { describe, it, expect, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSharedStorage } from '../../../hooks/useSharedStorage.js';

const store = {
  key: 'test-list',
  empty: [],
  load: (parsed) => (Array.isArray(parsed) ? parsed : null),
  save: (items) => localStorage.setItem('test-list', JSON.stringify(items)),
};
const stored = () => JSON.parse(localStorage.getItem(store.key));

function openTab() {
  const { result } = renderHook(() => useSharedStorage(store));
  const change = (fn) => act(() => result.current[1](fn));
  return {
    items: () => result.current[0],
    add: (item) => change((items) => [...items, item]),
    remove: (item) => change((items) => items.filter((other) => other !== item)),
    toggle: (item) =>
      change((items) =>
        items.includes(item) ? items.filter((other) => other !== item) : [...items, item]
      ),
    leave: () => change((items) => items),
  };
}

const storageEvent = (key) =>
  act(() => {
    window.dispatchEvent(
      new window.StorageEvent('storage', { key, newValue: localStorage.getItem(key) })
    );
  });

beforeEach(() => localStorage.clear());

describe('two tabs', () => {
  it('keep the changes of both, and a deletion stays deleted', () => {
    const a = openTab();
    a.add('1');
    const b = openTab();
    a.add('2');
    b.add('3');
    expect(stored()).toEqual(['1', '2', '3']);

    a.remove('1');
    b.add('4');
    expect(stored()).toEqual(['2', '3', '4']);
  });

  it('show each other their changes', () => {
    const a = openTab();
    const b = openTab();
    a.toggle('1');
    expect(b.items()).toEqual([]);
    storageEvent('another-key');
    expect(b.items()).toEqual([]);
    storageEvent(store.key);
    expect(b.items()).toEqual(['1']);
    // A click on the lit star in the second tab takes the star back.
    b.toggle('1');
    expect(stored()).toEqual([]);
  });

  it('a cleared storage does not empty an open tab', () => {
    const a = openTab();
    a.add('1');
    localStorage.clear();
    a.add('2');
    expect(stored()).toEqual(['1', '2']);
  });
});

describe('what storage holds', () => {
  it.each([['not JSON'], ['{"not":"a list"}']])('starts empty on an unusable value: %s', (raw) => {
    localStorage.setItem(store.key, raw);
    const tab = openTab();
    expect(tab.items()).toEqual([]);
    tab.add('1');
    expect(stored()).toEqual(['1']);
  });

  it('is written by a change alone', () => {
    const tab = openTab();
    tab.leave();
    expect(localStorage.getItem(store.key)).toBeNull();
  });
});
