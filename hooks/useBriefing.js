import { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { buildIndexEntry } from '../lib/briefing/buildIndexEntry.js';
import { describeFailedResponse, postWithRetry } from '../lib/persistence/postWithRetry.js';
import { makeId } from '../lib/makeId.js';
import { safeSetItem } from '../lib/persistence/safeStorage.js';
import { encodePasswordHeader } from '../lib/auth/passwordHeader.js';
import { useSharedStorage } from './useSharedStorage.js';

const CURRENT_KEY = 'aparture-briefing-current';
const HISTORY_KEY = 'aparture-briefing-index';
const UNSAVED_KEY = 'aparture-briefings-unsaved';

// Briefings that are not on disk are tried again this long after a load.
// The delay lets a password typed at the login form settle.
const UNSAVED_RETRY_DELAY_MS = 1000;

// Retention. Every saved briefing is a permanent record on disk
// (reports/briefings/<id>.json): nothing here ever deletes a cold file — only
// an explicit deleteBriefing does. The HOT index (the sidebar list) has no
// entry cap; it is only trimmed to fit localStorage, which it shares with
// the arXiv cache, the seen-papers index and the session hot tier. It is held
// to this share so it can't grow until it starves those neighbours (~6 KB an
// entry, so several hundred briefings), and it is also trimmed further on an
// actual QuotaExceededError. Trimming drops test runs (dry runs and minimal
// tests) oldest-first before any real briefing, then real briefings
// oldest-first; a trimmed briefing stays on disk.
const HOT_INDEX_BUDGET_CHARS = 1_500_000;

// Newest-first `entries` → indexes in eviction order: test runs oldest
// first, then real briefings oldest first.
function evictionOrder(entries) {
  const order = [];
  for (let i = entries.length - 1; i >= 0; i--) if (entries[i]?.testRun) order.push(i);
  for (let i = entries.length - 1; i >= 0; i--) if (!entries[i]?.testRun) order.push(i);
  return order;
}

// Trim the hot index (never below one entry) until its serialized size fits
// `budget`. Sizes are computed once per entry, not re-stringified per drop.
export function fitHotIndex(entries, budget = HOT_INDEX_BUDGET_CHARS) {
  const sizes = entries.map((e) => JSON.stringify(e).length + 1);
  let total = sizes.reduce((sum, n) => sum + n, 1);
  if (total <= budget) return entries;
  const dropped = new Set();
  for (const i of evictionOrder(entries)) {
    if (total <= budget || entries.length - dropped.size <= 1) break;
    dropped.add(i);
    total -= sizes[i];
  }
  return entries.filter((_, i) => !dropped.has(i));
}

// Drop the next entry in eviction order (for the quota-retry loop below).
function dropOne(entries) {
  const [victim] = evictionOrder(entries);
  return entries.filter((_, i) => i !== victim);
}

// Fields that can be dropped on quota pressure without losing the briefing
// itself: expand-on-click text blobs and the full pipeline-archive payload.
// Dropping them degrades the old-briefing view (quick summaries + full
// reports show placeholders; pipeline archive panel hides) but keeps the
// briefing readable.
const HEAVY_FIELDS = ['pipelineArchive', 'quickSummariesById', 'fullReportsById', 'figuresById'];

function stripHeavy(entry) {
  const out = { ...entry };
  for (const key of HEAVY_FIELDS) delete out[key];
  return out;
}

// Persist a newest-first array of briefings. On quota, trim entries from the
// hot index in eviction order (test runs first, then the oldest real ones);
// if that still doesn't fit, strip heavy fields. If all strategies fail, log
// and skip — in-memory state is preserved so the live session isn't
// disrupted; next reload will see the last successful write.
//
// Trimmed entries are NOT deleted from disk: their cold files stay as the
// permanent record (they just drop out of the sidebar list). The previous
// "unlink to stay consistent" behavior deleted real briefings for good —
// including whenever a dry run pushed the history past its cap.
function persistHistory(entries) {
  let toPersist = entries;
  for (;;) {
    if (safeSetItem(HISTORY_KEY, JSON.stringify(toPersist))) return;
    if (toPersist.length <= 1) break;
    toPersist = dropOne(toPersist);
    console.warn(
      `[useBriefing] localStorage quota exceeded; trimming the briefing index (${toPersist.length}/${entries.length} entries will be listed; trimmed briefings stay on disk)`
    );
  }
  const stripped = toPersist.map(stripHeavy);
  if (stripped.length > 0 && safeSetItem(HISTORY_KEY, JSON.stringify(stripped))) {
    console.warn(
      '[useBriefing] localStorage quota exceeded; persisted briefing history without pipeline archive / full reports'
    );
    return;
  }
  console.warn(
    '[useBriefing] localStorage quota exceeded; briefing history could not be persisted (in-memory state preserved for this session)'
  );
}

// Briefings the disk does not hold yet, as full entries. This list is separate
// from the current-briefing key because the next briefing replaces that one.
// When they do not fit, entries lose their heavy fields one at a time, the
// oldest first.
function persistUnsaved(entries) {
  const toStore = [...entries];
  for (let oldest = entries.length - 1; ; oldest--) {
    if (safeSetItem(UNSAVED_KEY, JSON.stringify(toStore))) return;
    if (oldest < 0) break;
    toStore[oldest] = stripHeavy(toStore[oldest]);
  }
  console.warn(
    '[useBriefing] localStorage quota exceeded; a briefing that is not on disk is held in memory only'
  );
}

function persistCurrent(entry) {
  if (typeof window === 'undefined') return;
  if (safeSetItem(CURRENT_KEY, JSON.stringify(entry))) return;
  // Quota fallback: drop heavy fields from the HOT tier, but flag the blob so
  // a later rehydrate (readStoredCurrent → loadBriefing) knows the in-memory
  // copy is incomplete and must be rehydrated from the COLD disk tier, where
  // storeOnDisk writes the full entry. Without this flag, loadBriefing's
  // fast path would return the stripped current and render placeholders for the
  // freshest briefing — the one most likely to have tripped quota.
  if (safeSetItem(CURRENT_KEY, JSON.stringify({ ...stripHeavy(entry), _strippedFromHot: true }))) {
    console.warn(
      '[useBriefing] localStorage quota exceeded; persisted current briefing without pipeline archive / full reports'
    );
    return;
  }
  console.warn(
    '[useBriefing] localStorage quota exceeded; current briefing could not be persisted (in-memory state preserved for this session)'
  );
}

/** Backfill legacy entries that lack id / timestamp / archived. */
function migrateEntry(entry, index) {
  if (entry.id && entry.timestamp !== undefined && entry.archived !== undefined) {
    return entry;
  }
  return {
    id: entry.id ?? `legacy-${entry.date ?? index}`,
    date: entry.date ?? 'unknown',
    timestamp: entry.timestamp ?? (entry.date ? new Date(entry.date + 'T00:00:00').getTime() : 0),
    briefing: entry.briefing,
    generationMetadata: entry.generationMetadata,
    archived: entry.archived ?? false,
  };
}

function readStoredCurrent() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CURRENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return migrateEntry(parsed, 0);
  } catch {
    return null;
  }
}

const LEGACY_HISTORY_KEY = 'aparture-briefing-history';

// Migration: move legacy single-key history entries to per-file storage +
// rebuild the index. No-op when the legacy key is absent. Failures (e.g. a
// transient 500) keep the affected entries in the legacy blob so a later
// attempt can retry — historically we removed the legacy key on partial
// failure, which silently orphaned briefings as soon as the post-migration
// disk file was missing.
async function migrateLegacyHistoryIfNeeded({ password, addToIndex }) {
  if (typeof window === 'undefined') return;
  // Earlier versions stored a copy of each run's reports here and never read it.
  window.localStorage.removeItem('aparture-last-analysis-run');
  const raw = window.localStorage.getItem(LEGACY_HISTORY_KEY);
  if (!raw) return;

  let legacy;
  try {
    legacy = JSON.parse(raw);
  } catch {
    window.localStorage.removeItem(LEGACY_HISTORY_KEY);
    return;
  }
  if (!Array.isArray(legacy)) {
    window.localStorage.removeItem(LEGACY_HISTORY_KEY);
    return;
  }

  const succeededIndexEntries = [];
  const remainingLegacy = [];
  for (let i = 0; i < legacy.length; i++) {
    const entry = migrateEntry(legacy[i], i);
    try {
      const res = await fetch('/api/briefings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, entry }),
      });
      if (!res.ok) {
        console.warn(`[useBriefing migration] POST failed for ${entry.id}: HTTP ${res.status}`);
        remainingLegacy.push(legacy[i]);
        continue;
      }
      succeededIndexEntries.push(buildIndexEntry(entry));
    } catch (err) {
      console.warn(`[useBriefing migration] POST threw for ${entry.id}:`, err);
      remainingLegacy.push(legacy[i]);
    }
  }

  // Before the legacy key goes, so that no briefing drops out of both.
  addToIndex(succeededIndexEntries);
  if (remainingLegacy.length === 0) {
    window.localStorage.removeItem(LEGACY_HISTORY_KEY);
  } else {
    // On quota failure the legacy key keeps its previous (fuller) contents —
    // the next attempt re-POSTs already-migrated entries, which is idempotent
    // (same ids overwrite the same files on disk).
    if (!safeSetItem(LEGACY_HISTORY_KEY, JSON.stringify(remainingLegacy))) {
      console.warn(
        '[useBriefing migration] localStorage quota exceeded; trimmed legacy blob could not be persisted'
      );
    }
    console.warn(
      `[useBriefing migration] ${remainingLegacy.length}/${legacy.length} legacy entries could not be migrated; will retry later`
    );
  }
}

const HISTORY_STORE = {
  key: HISTORY_KEY,
  empty: [],
  load: (parsed) => parsed.map((b, i) => buildIndexEntry(migrateEntry(b, i))),
  save: persistHistory,
};

const UNSAVED_STORE = {
  key: UNSAVED_KEY,
  empty: [],
  load: (parsed) => (Array.isArray(parsed) ? parsed : null),
  save: persistUnsaved,
};

/** A ref to the latest committed value, for callbacks that must stay stable. */
function useLatest(value) {
  const ref = useRef(value);
  useEffect(() => {
    ref.current = value;
  }, [value]);
  return ref;
}

/**
 * @param {{ password?: string, onStored?: (entry: object) => void }} [opts]
 *   `onStored` is called once a briefing is safely on disk, which can be on a
 *   later visit when the first save failed.
 */
export function useBriefing({ password = '', onStored } = {}) {
  const [current, setCurrent] = useState(readStoredCurrent);
  const [history, updateHistory] = useSharedStorage(HISTORY_STORE);
  // Every briefing that the disk does not hold, also while its first save runs.
  const [notOnDisk, updateNotOnDisk] = useSharedStorage(UNSAVED_STORE);
  // The ones to tell the reader about: left by an earlier visit, or failed.
  const [failedIds, setFailedIds] = useState(() => new Set(notOnDisk.map((b) => b.id)));
  const unsaved = useMemo(
    () => notOnDisk.filter((b) => failedIds.has(b.id)),
    [notOnDisk, failedIds]
  );
  // Why the last disk save failed, and whether a retry is under way.
  const [saveError, setSaveError] = useState(null);
  const [retryingUnsaved, setRetryingUnsaved] = useState(false);

  const passwordRef = useLatest(password);
  const currentRef = useLatest(current);
  const historyRef = useLatest(history);
  const notOnDiskRef = useLatest(notOnDisk);
  const unsavedRef = useLatest(unsaved);
  const onStoredRef = useLatest(onStored);

  // Adds entries rebuilt from disk or from the legacy key. A rebuilt entry
  // replaces the listed one with the same id.
  const addToIndex = useCallback(
    (entries) =>
      updateHistory((prev) => {
        const byId = new Map([...prev, ...entries].map((entry) => [entry.id, entry]));
        return fitHotIndex(
          [...byId.values()].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))
        );
      }),
    [updateHistory]
  );

  // Migration from the legacy single-key history to filesystem + search-
  // capable index. Depends on `password` so it waits for the store-hydrated
  // value rather than firing once on mount with an empty string — the latter
  // would 401 every per-entry POST and strand the entries in the legacy blob
  // forever, repeating on every reload (same failure mode as the seen-papers
  // v2 migration, fixed in useSeenPapers). The success ref blocks re-runs once
  // the legacy key is fully drained; partial failures leave it unset so the
  // next password change gets another shot.
  const legacyMigrationSuccessRef = useRef(false);
  useEffect(() => {
    if (!password || legacyMigrationSuccessRef.current) return;
    let cancelled = false;
    migrateLegacyHistoryIfNeeded({ password, addToIndex })
      .then(() => {
        if (cancelled) return;
        // Only seal once the legacy key is gone (every entry POSTed, or there
        // was nothing to migrate). Entries retained for retry leave it unset.
        if (typeof window !== 'undefined' && !window.localStorage.getItem(LEGACY_HISTORY_KEY)) {
          legacyMigrationSuccessRef.current = true;
        }
      })
      .catch((err) => {
        console.warn('[useBriefing migration] failed:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [password, addToIndex]);

  // Fallback: when the local hot-tier index is empty but disk has briefings
  // (e.g. fresh machine on a Dropbox-synced repo, or localStorage was
  // cleared), rebuild the index from disk so the UI list isn't blank. The
  // tried-ref is only set on a DEFINITIVE outcome (rebuild succeeded, disk is
  // empty, or the hot index already has entries) — cancellation and transient
  // non-OK/network failures leave it unset so the password-dep retry still
  // works instead of permanently forfeiting the rebuild for the session.
  const reindexTriedRef = useRef(false);
  useEffect(() => {
    if (!password || reindexTriedRef.current) return;
    let cancelled = false;
    const handle = setTimeout(async () => {
      if (cancelled) return;
      // Give legacy migration a tick to land; if it produced entries we
      // don't need to refetch from disk.
      if (historyRef.current.length > 0) {
        reindexTriedRef.current = true;
        return;
      }
      try {
        const res = await fetch('/api/briefings?index=1', {
          headers: { 'x-aparture-password': encodePasswordHeader(password) },
        });
        if (cancelled) return;
        if (!res.ok) {
          // Transient (401 pre-hydration, 5xx, ...) — leave the ref unset so a
          // later password change retries.
          console.warn(`[useBriefing reindex] HTTP ${res.status}; will retry`);
          return;
        }
        const { entries = [] } = await res.json();
        if (cancelled) return;
        if (entries.length === 0) {
          // Definitive: disk has no briefings, nothing to rebuild.
          reindexTriedRef.current = true;
          return;
        }
        addToIndex(entries);
        reindexTriedRef.current = true;
      } catch (err) {
        console.warn('[useBriefing reindex] failed:', err);
      }
    }, 50);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [password, addToIndex, historyRef]);

  const deleteFile = useCallback(
    async (id) => {
      try {
        await fetch(`/api/briefings/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: { 'x-aparture-password': encodePasswordHeader(passwordRef.current) },
        });
      } catch (err) {
        console.warn('[useBriefing] delete failed for', id, err);
      }
    },
    [passwordRef]
  );

  const patchArchived = useCallback(
    async (id, archived) => {
      try {
        await fetch(`/api/briefings/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: passwordRef.current, patch: { archived } }),
        });
      } catch (err) {
        console.warn('[useBriefing] toggleArchive failed for', id, err);
      }
    },
    [passwordRef]
  );

  const deletedRef = useRef(new Set());

  // Write a briefing to disk. It is on the unsaved list from before the first
  // attempt until it is on disk, so closing the tab in between loses nothing.
  // App shows the ones that failed above every page. The briefing stays
  // readable either way (see loadBriefing).
  const storeOnDisk = useCallback(
    async (entry) => {
      const { id } = entry;
      const isDeleted = () => deletedRef.current.has(id);
      if (isDeleted()) return;
      updateNotOnDisk((prev) => (prev.some((b) => b.id === id) ? prev : [entry, ...prev]));
      const { saved, error } = await postWithRetry(
        '/api/briefings',
        { password: passwordRef.current, entry },
        { label: '[useBriefing] saving the briefing to disk', isStale: isDeleted }
      );
      // The reader can delete or archive the briefing while it is being saved.
      // Those requests may have found no file, so they are repeated here.
      if (isDeleted()) {
        if (saved) await deleteFile(id);
        return;
      }
      if (!saved) {
        setSaveError(error);
        setFailedIds((prev) => new Set(prev).add(id));
        return;
      }
      const latest = notOnDiskRef.current.find((b) => b.id === id);
      if (latest && latest.archived !== entry.archived) await patchArchived(id, latest.archived);
      updateNotOnDisk((prev) => prev.filter((b) => b.id !== id));
      onStoredRef.current?.(entry);
    },
    [updateNotOnDisk, deleteFile, patchArchived, passwordRef, notOnDiskRef, onStoredRef]
  );

  const retryUnsaved = useCallback(async () => {
    setRetryingUnsaved(true);
    try {
      for (const entry of unsavedRef.current) {
        // The current-briefing key may hold a fuller copy than the unsaved
        // list, which drops the heavy fields when localStorage is full.
        const full = currentRef.current;
        await storeOnDisk(full?.id === entry.id && !full._strippedFromHot ? full : entry);
      }
    } finally {
      setRetryingUnsaved(false);
    }
  }, [storeOnDisk, unsavedRef, currentRef]);

  useEffect(() => {
    if (!password || unsavedRef.current.length === 0) return;
    const handle = setTimeout(retryUnsaved, UNSAVED_RETRY_DELAY_MS);
    return () => clearTimeout(handle);
  }, [password, retryUnsaved, unsavedRef]);

  const saveBriefing = useCallback(
    async (
      date,
      briefing,
      generationMetadata,
      {
        runId,
        quickSummariesById,
        fullReportsById,
        figuresById,
        pipelineArchive,
        editorQuestions,
      } = {}
    ) => {
      const id = makeId();
      const entry = {
        id,
        ...(runId ? { runId } : {}),
        date,
        timestamp: Date.now(),
        briefing,
        archived: false,
        ...(generationMetadata !== undefined ? { generationMetadata } : {}),
        ...(quickSummariesById ? { quickSummariesById } : {}),
        ...(fullReportsById ? { fullReportsById } : {}),
        ...(figuresById ? { figuresById } : {}),
        ...(pipelineArchive ? { pipelineArchive } : {}),
        ...(Array.isArray(editorQuestions) && editorQuestions.length > 0
          ? { editorQuestions }
          : {}),
      };
      setCurrent(entry);
      persistCurrent(entry);
      // No entry cap and no cold-file deletion (see the retention note at
      // the top): only the storage budget trims the hot index, test runs
      // first, so a dry run never pushes out a real briefing.
      updateHistory((prev) => fitHotIndex([buildIndexEntry(entry), ...prev]));
      await storeOnDisk(entry);
      return id;
    },
    [storeOnDisk, updateHistory]
  );

  // Resolves to the entry, or to null when the disk has no such file. Any
  // other failure throws, because the file may be healthy.
  const loadBriefing = useCallback(
    async (id) => {
      // Fast path: the current briefing has its heavy fields in memory already.
      // Skip it when the in-memory copy was rehydrated from a quota-stripped hot
      // blob (`_strippedFromHot`) — that copy is missing pipelineArchive /
      // quickSummariesById / fullReportsById and would render placeholders. Fall
      // through to the disk GET below, which holds the full entry.
      const state = currentRef.current;
      if (state?.id === id && !state._strippedFromHot) return state;

      const unsavedCopy = notOnDiskRef.current.find((b) => b.id === id);
      if (unsavedCopy) return unsavedCopy;

      const res = await fetch(`/api/briefings/${encodeURIComponent(id)}`, {
        headers: { 'x-aparture-password': encodePasswordHeader(passwordRef.current) },
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(await describeFailedResponse(res));
      return res.json();
    },
    [currentRef, notOnDiskRef, passwordRef]
  );

  // Drops a briefing from this browser. The disk is left alone.
  const forgetBriefing = useCallback(
    (id) => {
      const without = (prev) => prev.filter((b) => b.id !== id);
      updateHistory(without);
      updateNotOnDisk(without);
      setCurrent((prev) => {
        if (prev?.id === id) {
          if (typeof window !== 'undefined') {
            window.localStorage.removeItem(CURRENT_KEY);
          }
          return null;
        }
        return prev;
      });
    },
    [updateHistory, updateNotOnDisk]
  );

  const deleteBriefing = useCallback(
    async (id) => {
      deletedRef.current.add(id);
      forgetBriefing(id);
      await deleteFile(id);
    },
    [forgetBriefing, deleteFile]
  );

  const toggleArchive = useCallback(
    async (id) => {
      const entry = historyRef.current.find((b) => b.id === id);
      if (!entry) return;
      const nextArchived = !entry.archived;

      const setArchived = (prev) =>
        prev.map((b) => (b.id === id ? { ...b, archived: nextArchived } : b));
      updateHistory(setArchived);
      updateNotOnDisk(setArchived);

      // Keep the current briefing in sync when the toggled entry IS current,
      // so loadBriefing's fast path doesn't return a stale archived flag.
      setCurrent((prev) => {
        if (prev?.id !== id) return prev;
        const next = { ...prev, archived: nextArchived };
        persistCurrent(next);
        return next;
      });

      await patchArchived(id, nextArchived);
    },
    [updateHistory, updateNotOnDisk, patchArchived, historyRef]
  );

  return {
    current,
    history,
    saveBriefing,
    deleteBriefing,
    forgetBriefing,
    toggleArchive,
    loadBriefing,
    unsaved,
    saveError,
    retryingUnsaved,
    retryUnsaved,
  };
}
