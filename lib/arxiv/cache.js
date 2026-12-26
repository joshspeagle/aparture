// localStorage-backed cache of harvest results.

export const STORAGE_KEY = 'aparture-arxiv-cache';
// 2: records carry `announced` and `revised`.
export const SCHEMA_VERSION = 2;
// Half of a common 5M-character quota, about 1,500 papers. Settings, sessions
// and briefings share the rest.
const MAX_CHARS = 2_500_000;

function readAll() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) ?? {};
  } catch {
    return {};
  }
}

function tryWrite(text) {
  try {
    localStorage.setItem(STORAGE_KEY, text);
    return true;
  } catch {
    return false;
  }
}

// windowSemantics is optional: only fill-up entries carry it (their records
// are post-filtered per semantics, so the toggle changes the payload). When
// absent the key shape is unchanged, keeping pre-existing broad-fetch
// entries readable.
function buildKey({ set, from, until, mode, windowSemantics }) {
  const base = `${set}|${from}|${until}|${mode}`;
  return windowSemantics ? `${base}|${windowSemantics}` : base;
}

// Keys hold dates, so an old entry is never looked up again and has to be
// dropped here.
function readLive(ttlMinutes, now) {
  const all = readAll();
  const live = Object.entries(all).filter(
    ([, entry]) =>
      entry.schemaVersion === SCHEMA_VERSION && !(now - entry.cachedAt > ttlMinutes * 60 * 1000)
  );
  return { entries: Object.fromEntries(live), dropped: Object.keys(all).length - live.length };
}

export function lookup({ set, from, until, mode, windowSemantics, ttlMinutes, now = Date.now() }) {
  const { entries, dropped } = readLive(ttlMinutes, now);
  if (dropped > 0) tryWrite(JSON.stringify(entries));
  const entry = entries[buildKey({ set, from, until, mode, windowSemantics })];
  return entry ? { records: entry.records, cachedAt: entry.cachedAt } : null;
}

// Never throws, because a failed write costs one repeated request at most.
export function store({
  set,
  from,
  until,
  mode,
  windowSemantics,
  records,
  ttlMinutes,
  now = Date.now(),
}) {
  const { entries } = readLive(ttlMinutes, now);
  const key = buildKey({ set, from, until, mode, windowSemantics });
  delete entries[key];
  const entry = { records, schemaVersion: SCHEMA_VERSION, cachedAt: now };
  let oldestFirst = Object.keys(entries).sort((a, b) => entries[a].cachedAt - entries[b].cachedAt);
  if (JSON.stringify(entry).length <= MAX_CHARS) entries[key] = entry;

  // Over the budget or the browser's quota: evict the oldest half and retry.
  for (;;) {
    const text = JSON.stringify(entries);
    if (text.length <= MAX_CHARS && tryWrite(text)) return;
    if (oldestFirst.length === 0) break;
    const evicted = Math.ceil(oldestFirst.length / 2);
    for (const old of oldestFirst.slice(0, evicted)) delete entries[old];
    oldestFirst = oldestFirst.slice(evicted);
  }
  clear();
}

export function clear() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // The browser denies storage, so there is nothing to clear.
  }
}
