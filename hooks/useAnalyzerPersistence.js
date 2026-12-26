// localStorage persistence for the ArxivAnalyzer shell.
// Extracted from components/ArxivAnalyzer.js (Phase 1.5.1 F3).
//
// Owns:
// - DEFAULT_CONFIG + readInitialConfig (synchronous lazy state initializer
//   used as useState(readInitialConfig) so hooks that depend on config see
//   the real persisted values on first render, not the hardcoded default).
// - The on-mount load effect that restores non-config state.
// - The debounced save effect that writes a tiered session snapshot:
//   hot tier (localStorage, capped ~600KB via buildHotEntry) + cold tier
//   (filesystem via POST /api/sessions, full results + filter verdicts).
//
// Tiered store mirrors hooks/useBriefing.js (briefings tier shipped 2026-04-21).
// Heavy fields (results.allPapers, results.scoredPapers, full filterResults
// arrays) are dropped from the hot blob — they live only on disk now.

import { useCallback, useEffect, useRef } from 'react';
import { DEFAULT_MODEL_ID, DEFAULT_STAGE_MODELS, getModel } from '../utils/models.js';
import { runInfoOf } from '../lib/analyzer/runInfo.js';
import { postWithRetry } from '../lib/persistence/postWithRetry.js';
import { safeSetItem } from '../lib/persistence/safeStorage.js';
import { encodePasswordHeader } from '../lib/auth/passwordHeader.js';
import { runLogOf, withRunLog } from '../lib/session/runLog.js';
import { buildHotEntry, buildColdEntry } from '../lib/session/buildHotEntry.js';
import { BLANK_PROFILE_TEMPLATE } from '../lib/profile/starterTemplates.js';
import { useAnalyzerStore } from '../stores/analyzerStore.js';
import { resolvePodcastLength } from '../lib/notebooklm/podcastLength.js';

const STORAGE_KEY = 'arxivAnalyzerState';
const SAVE_DEBOUNCE_MS = 400;

function generateSessionId() {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// Model ids removed from utils/models.js → their closest current
// replacement. Shared between the config migrations (which walk config's
// model slots) and the load effect's notebookLM.model repair — the
// notebookLM model does NOT live in config (it persists at
// hotEntry.notebookLM.model, see lib/session/buildHotEntry.js), so the
// config migration alone can't fix it. Values must be registered ids: the
// models test asserts it, so a later removal can't strand a mapping.
export const RETIRED_MODEL_REMAP = {
  // Anthropic: each model moves to the current one in its line. Opus stops at
  // 5.5: Opus 5.6 rejects every request from an org on zero data retention,
  // and a migration must not break a config that works. Fable already had that
  // requirement.
  'claude-fable-5': 'claude-fable-5.2',
  'claude-fable-5.1': 'claude-fable-5.2',
  'claude-opus-4.1': 'claude-opus-5.5',
  'claude-opus-4.5': 'claude-opus-5.5',
  'claude-opus-4.6': 'claude-opus-5.5',
  'claude-opus-4.7': 'claude-opus-5.5',
  'claude-opus-4-8': 'claude-opus-5.5',
  'claude-opus-4.8': 'claude-opus-5.5',
  'claude-opus-5': 'claude-opus-5.5',
  'claude-sonnet-4': 'claude-sonnet-5.6',
  'claude-sonnet-4.5': 'claude-sonnet-5.6',
  'claude-sonnet-4.6': 'claude-sonnet-5.6',
  'claude-sonnet-5': 'claude-sonnet-5.6',
  'claude-sonnet-5.5': 'claude-sonnet-5.6',
  'claude-haiku-3.5': 'claude-haiku-5.5',
  'claude-haiku-4.5': 'claude-haiku-5.5',
  // OpenAI: the same rule. Models from before the tier names go to Sol, their
  // small versions to Luna.
  'gpt-6-astra': 'gpt-6.3-astra',
  'gpt-5': 'gpt-6.2-sol',
  'gpt-5.2': 'gpt-6.2-sol',
  'gpt-5.4': 'gpt-6.2-sol',
  'gpt-5.6-sol': 'gpt-6.2-sol',
  'gpt-6.1-sol': 'gpt-6.2-sol',
  'gpt-5.6-terra': 'gpt-6.1-terra',
  'gpt-5-mini': 'gpt-6-luna',
  'gpt-5-nano': 'gpt-6-luna',
  'gpt-5.4-mini': 'gpt-6-luna',
  'gpt-5.4-nano': 'gpt-6-luna',
  'gpt-5.6-luna': 'gpt-6-luna',
  // Google: the upgrade targets on its model-choice page, except that
  // Flash-Lite models go to Helium too, at a higher price, because Aparture
  // no longer offers a Flash model. Neon and Carbon need a paid key.
  'gemini-2.5-flash': 'gemini-helium',
  'gemini-2.5-flash-lite': 'gemini-helium',
  'gemini-2.5-pro': 'gemini-helium',
  'gemini-3-flash': 'gemini-helium',
  'gemini-3.1-flash-lite': 'gemini-helium',
  'gemini-3.5-flash': 'gemini-helium',
  'gemini-3.5-flash-lite': 'gemini-helium',
  'gemini-3.6-flash': 'gemini-helium',
  'gemini-3.8-flash': 'gemini-helium',
  'gemini-3-pro': 'gemini-4-neon',
  'gemini-3.1-pro': 'gemini-4-neon',
  'gemini-4-argon': 'gemini-4-carbon',
};

// Every config slot that names a model.
const MODEL_SLOTS = [
  'filterModel',
  'scoringModel',
  'postProcessingModel',
  'pdfModel',
  'briefingModel',
  'quickSummaryModel',
  'notebookLMModel',
  'refusalFallbackModel',
];

// The registered model that a saved id stands for: itself, its replacement if it
// was removed, or `fallback`, because calls to any other id fail.
function currentModelId(savedId, fallback) {
  const id = RETIRED_MODEL_REMAP[savedId] ?? savedId;
  return getModel(id) ? id : fallback;
}

// The podcast model is saved with the podcast settings, outside config.
const { notebookLMModel: _podcastModel, ...PIPELINE_MODEL_DEFAULTS } = DEFAULT_STAGE_MODELS;

export const DEFAULT_CONFIG = {
  version: 12,
  // Neutral first-run defaults (2026-07): fresh installs get a small starter
  // category set and the bracketed fill-in profile template instead of a
  // personal research profile. The old shipped profile lives on as the
  // 'breadth-example' entry in lib/profile/starterTemplates.js. Existing
  // users are unaffected — readInitialConfig merges their saved config over
  // these defaults, and both keys exist in every v2+ saved config.
  selectedCategories: ['cs.LG', 'stat.ML'],
  scoringCriteria: BLANK_PROFILE_TEMPLATE,
  maxDeepAnalysis: 30,
  finalOutputCount: 30,
  daysBack: 1,
  batchSize: 3,
  // 5 attempts (initial + 4 retries) with exponential + jittered backoff in
  // makeRobustAPICall covers a ~31s quota dip — well within Gemini's 60s
  // RPM reset window. Tunable via Settings.
  maxRetries: 4,
  // What to do when a provider's safety classifier declines a call
  // (HTTP 422 CONTENT_REFUSAL — see lib/llm/RefusalError.js). Refusals are
  // deterministic, so they never enter the maxRetries ladder above.
  //   'skip'     — record it, drop the affected paper/batch, keep the run
  //                going. Default: an unattended overnight run shouldn't die
  //                because one paper tripped a classifier.
  //   'fallback' — re-issue once against refusalFallbackModel, then skip if
  //                that refuses too. Costs a call on a model the user didn't
  //                pick for the slot, which is why it isn't the default.
  //   'fail'     — halt the run on the first refusal.
  refusalPolicy: 'skip',
  // Only consulted when refusalPolicy === 'fallback'. Any registry model id;
  // may be a different provider than the slot it's covering (the route
  // resolves provider and key from the model id it receives). Empty disables
  // the fallback leg, degrading 'fallback' to 'skip'.
  refusalFallbackModel: '',
  // Every pipeline model slot: filterModel, scoringModel, postProcessingModel,
  // pdfModel, quickSummaryModel, briefingModel. Change defaults in
  // STAGE_MODELS (utils/models.js).
  ...PIPELINE_MODEL_DEFAULTS,
  useQuickFilter: true,
  filterBatchSize: 3,
  // Number of filter batches fired in parallel. Clamped 1–20 in pipeline.js.
  filterConcurrency: 3,
  categoriesToScore: ['YES', 'MAYBE'],
  scoringBatchSize: 3,
  // Number of scoring batches fired in parallel. Clamped 1–20 in pipeline.js.
  scoringConcurrency: 3,
  enableScorePostProcessing: true,
  postProcessingCount: 50,
  postProcessingBatchSize: 5,
  // Number of post-processing (Stage 3.5) batches fired in parallel. Clamped 1–20.
  postProcessingConcurrency: 3,
  // Stage 3 parallel analysis width. Default 3 is safe across provider tiers
  // (Anthropic Tier 1 with cache warmup; Google/OpenAI have headroom). Clamped
  // 1–20 in pipeline.js.
  pdfAnalysisConcurrency: 3,
  // Number of quick-summary calls fired in parallel during briefing prep.
  // Provider rate limits are the practical ceiling; default 5 is conservative.
  quickSummaryConcurrency: 5,
  pauseAfterFilter: true,
  pauseBeforeBriefing: true,
  briefingRetryOnYes: true,
  briefingRetryOnMaybe: false,
  // One small call on the briefing model after each briefing: up to two
  // tap-to-answer questions when the day's papers expose a gap in the
  // profile (pages/api/editor-questions.js). Answers feed suggest-profile.
  editorQuestions: true,
  // After a briefing, ask the briefing model for profile proposals when the
  // pending feedback adds up (lib/profile/autoProposals.js). One call per
  // round; the reader reviews the proposals before anything changes.
  autoProposals: true,
  maxAbstractDisplay: 500,
  arxivIngestion: 'auto',
  minPapersPerSubcategory: 5,
  lookbackExtensions: [3, 7, 14],
  arxivCacheTtlMinutes: 60,
  arxivWindowSemantics: 'submitted-only',
  // Duplicate detection: when true (default), papers seen in any session
  // run within the last 90 days are dropped from the fetch result before
  // any LLM call. When false, duplicates are kept but tagged with
  // isDuplicate/firstSeenDate and rendered with a "seen before" badge.
  removeDuplicates: true,
  // MS gate: when true (default), the pipeline pauses before launching
  // Stage 4 PDF analysis so the user can review the top-N list and
  // star/dismiss papers before committing to (potentially expensive) PDF runs.
  pauseBeforeDeepAnalysis: true,
};

// Integer config fields (all edited via SettingsPanel's integerInputProps).
// The panel allows '' while typing and clamps on blur — but the 400ms
// debounced save can persist the in-flight '' (and blur never runs if the
// tab closes), so numeric keys could reload as '' and break slicing math
// (`.slice(0, '')` → empty top-N). normalizeIntegerConfigFields restores the
// DEFAULT_CONFIG value for any non-finite entry. Load time (readInitialConfig)
// is the single persistence chokepoint where it's applied — everything read
// back from storage passes through it, so a mid-edit '' that reaches the hot
// blob can never survive a reload. (The blur clamp in components/settings/
// shared.js still fixes the live in-memory value.)
export const INTEGER_CONFIG_KEYS = [
  'maxDeepAnalysis',
  'finalOutputCount',
  'daysBack',
  'batchSize',
  'maxRetries',
  'filterBatchSize',
  'filterConcurrency',
  'scoringBatchSize',
  'scoringConcurrency',
  'postProcessingCount',
  'postProcessingBatchSize',
  'postProcessingConcurrency',
  'pdfAnalysisConcurrency',
  'quickSummaryConcurrency',
  'maxAbstractDisplay',
  'minPapersPerSubcategory',
  'arxivCacheTtlMinutes',
];

export function normalizeIntegerConfigFields(config) {
  let changed = false;
  const next = { ...config };
  for (const key of INTEGER_CONFIG_KEYS) {
    if (typeof next[key] !== 'number' || !Number.isFinite(next[key])) {
      next[key] = DEFAULT_CONFIG[key];
      changed = true;
    }
  }
  return changed ? next : config;
}

// Migrate legacy config shapes in place and return the current shape.
export function migrateLegacyConfig(config) {
  // Old `categories` string → selectedCategories array
  if (typeof config.categories === 'string' && !config.selectedCategories) {
    config.selectedCategories = config.categories
      .split(',')
      .map((c) => c.trim())
      .filter((c) => c);
    delete config.categories;
  }

  // Before v2 → fresh defaults, with the reader's own profile and categories.
  if (!config.version || config.version < 2) {
    const { scoringCriteria, selectedCategories } = config;
    return {
      version: DEFAULT_CONFIG.version,
      ...(scoringCriteria ? { scoringCriteria } : {}),
      ...(selectedCategories?.length > 0 ? { selectedCategories } : {}),
    };
  }

  // The two shape conversions below copy old model ids into the current slots,
  // so they run before the version steps that remap retired ids.

  // Two-model → three-model setup
  if (config.screeningModel && !config.scoringModel) {
    config.filterModel = DEFAULT_CONFIG.filterModel;
    config.scoringModel = config.screeningModel;
    config.pdfModel = config.deepAnalysisModel ?? DEFAULT_CONFIG.pdfModel;
    config.filterBatchSize = 3;
    config.scoringBatchSize = config.batchSize || 3;
    config.useQuickFilter = false;
    config.categoriesToScore = ['YES', 'MAYBE'];
    delete config.screeningModel;
    delete config.deepAnalysisModel;
  }

  // Single-model → three-model setup
  if (config.selectedModel) {
    config.filterModel = DEFAULT_CONFIG.filterModel;
    config.scoringModel = DEFAULT_CONFIG.scoringModel;
    config.pdfModel = config.selectedModel;
    delete config.selectedModel;
  }

  // v2 → v3: introduces arxivIngestion key. v2 users predate the new default,
  // so give them the same 'auto' default as fresh installs — they can opt out
  // via advanced settings if the breaker fallback ever surprises them.
  if (config.version === 2) {
    config.arxivIngestion = 'auto';
    config.version = 3;
  }

  // v3 → v4: introduces fill-up controls (matches DEFAULT_CONFIG values).
  if (config.version === 3) {
    config.minPapersPerSubcategory = 5;
    config.lookbackExtensions = [3, 7, 14];
    config.version = 4;
  }

  // v4 → v5: introduces arxivCacheTtlMinutes (matches DEFAULT_CONFIG value).
  if (config.version === 4) {
    config.arxivCacheTtlMinutes = 60;
    config.version = 5;
  }

  // v5 → v6: introduces arxivWindowSemantics. Default 'submitted-only' preserves
  // pre-OAI behavior (drops v2-of-old papers); users opt in to 'submitted-or-updated'.
  if (config.version === 5) {
    config.arxivWindowSemantics = 'submitted-only';
    config.version = 6;
  }

  // v6 → v7: introduces removeDuplicates. Default `true` matches new installs.
  if (config.version === 6) {
    config.removeDuplicates = true;
    config.version = 7;
  }

  // v7 → v8: introduces pauseBeforeDeepAnalysis. Default `true` matches new
  // installs; use ?? so an explicit `false` in a v7 config is preserved.
  if (config.version === 7) {
    config.pauseBeforeDeepAnalysis = config.pauseBeforeDeepAnalysis ?? true;
    config.version = 8;
  }

  // v8 → v9 and v9 → v10: the 2026-07 and 2026-10 model refreshes. The step at
  // the end remaps every id those two removed.
  if (config.version === 8 || config.version === 9) {
    config.version = 10;
  }

  // v10 → v11: introduces autoProposals. Default `true` matches new installs;
  // ?? keeps an explicit `false`.
  if (config.version === 10) {
    config.autoProposals = config.autoProposals ?? true;
    config.version = 11;
  }

  // v11 → v12: the 2026-12 model refresh, applied below.
  if (config.version === 11) {
    config.version = 12;
  }

  // Every load, not only an upgrade, because an older build can write a removed
  // model under the current version. refusalFallbackModel defaults to none.
  for (const slot of MODEL_SLOTS) {
    if (slot in config) {
      config[slot] = currentModelId(config[slot], DEFAULT_STAGE_MODELS[slot] ?? '');
    }
  }

  return config;
}

// Synchronously read the persisted config on first render so hooks that
// depend on config.scoringCriteria (notably useProfile) see the real value,
// not the default. SSR-safe.
export function readInitialConfig() {
  if (typeof window === 'undefined') return DEFAULT_CONFIG;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw);
    if (!parsed?.config) return DEFAULT_CONFIG;

    const merged = { ...DEFAULT_CONFIG, ...migrateLegacyConfig(parsed.config) };
    // Repair integer fields persisted mid-edit as '' (see
    // normalizeIntegerConfigFields) so numeric keys never reload as ''.
    return normalizeIntegerConfigFields(merged);
  } catch {
    return DEFAULT_CONFIG;
  }
}

/**
 * Logout: removes the saved password and keeps the settings, which share the
 * key with it. `config` is written too, because the debounced save of a change
 * made just before logout is cancelled.
 */
export function forgetStoredPassword(config) {
  const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}');
  // Removed first, so that the password goes even if the settings do not fit.
  window.localStorage.removeItem(STORAGE_KEY);
  safeSetItem(STORAGE_KEY, JSON.stringify({ ...stored, config, password: '' }));
}

// Lazy-fetch the cold-tier session payload by id. Returns null on any
// failure (404, network, parse) so the load effect can fall through to
// the hot-tier-only state.
async function fetchColdSession(sessionId, password) {
  if (!sessionId) return null;
  try {
    // Password travels in a header, not the query string (query values leak
    // into dev-server logs and browser history).
    const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, {
      headers: { 'x-aparture-password': encodePasswordHeader(password) },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    console.warn('[useAnalyzerPersistence] failed to load cold session:', err);
    return null;
  }
}

// The stage is not stored. A run whose PDF stage ended has a final score on
// every ranked paper, and its restored results stand under a finished timeline.
function restoreStage(finalRanking) {
  if (!finalRanking?.length || !finalRanking.every((p) => p.finalScore != null)) return;
  useAnalyzerStore
    .getState()
    .setProcessing((prev) => (prev.isRunning ? prev : { ...prev, stage: 'complete' }));
}

export function useAnalyzerPersistence({
  // state values (for save)
  config,
  results,
  filterResults,
  processingTiming,
  testState,
  podcastDuration,
  notebookLMModel,
  notebookLMContent,
  password,
  isAuthenticated,
  // setters (for load)
  setResults,
  setFilterResults,
  setProcessingTiming,
  setTestState,
  setPodcastDuration,
  setNotebookLMModel,
  setNotebookLMContent,
  setPassword,
  setIsAuthenticated,
  // Optional callback fired after a successful cold-tier session POST.
  // Receives (allPapers, saveTimestamp) where saveTimestamp is Date.now() at
  // write time, captured before the fetch (so retries-with-the-same-payload
  // don't drift the recorded date). Used by useSeenPapers to grow its
  // dedupe index incrementally; not invoked when the POST fails or when
  // the cold tier is skipped (no results yet / not authenticated).
  onColdSessionSaved,
  // Optional callback fired when the cold-tier session POST fails on every
  // retry attempt. Lets the shell surface a visible, non-blocking warning
  // (e.g. addError) so the user knows the heavy run data (allPapers /
  // scoredPapers / full verdicts — which live ONLY on disk) was not durably
  // saved and will be lost on refresh. The run/UI continues regardless.
  onColdSaveFailed,
}) {
  // Persistent session id. Read from the hot blob on first load if present;
  // otherwise lazily generated on the first save. Survives renders via ref.
  const sessionIdRef = useRef(null);

  // Reload-clobber guard. The mount-time hot restore (setResults + setPassword
  // below) re-triggers the debounced save effect, whose cold POST is built from
  // in-memory results where allPapers/scoredPapers/filter buckets are still
  // EMPTY (the hot blob only carries finalRanking + counts). Without a gate,
  // that POST overwrites the on-disk session file's heavy fields with empty
  // arrays — and if the in-flight cold GET then fails (or the tab closes in
  // the window), the run data is permanently destroyed. Cold POSTs are held
  // until the mount-time cold load has SETTLED: success, failure, or
  // nothing-to-load all count as settled. Fresh runs are unaffected — with no
  // sessionId/cold-fetch to wait on, the ref flips true synchronously on mount,
  // well before the first 400ms-debounced save fires.
  const coldLoadSettledRef = useRef(false);
  // Set when the mount-time cold GET failed for an ADOPTED (pre-existing)
  // sessionId: the on-disk file may still hold heavy data we couldn't read, so
  // additionally skip cold POSTs whose heavy fields are all empty — they could
  // only clobber. Cleared as soon as a save carries real heavy data (a new run
  // legitimately supersedes the old file).
  const blockEmptyColdSaveRef = useRef(false);

  // Load on mount. Config is already restored by readInitialConfig at
  // useState init time, so this effect only restores non-config state.
  // Two paths:
  //   1) New (tiered) blob — hot tier carries finalRanking + filter counts;
  //      full allPapers/scoredPapers/verdicts come from cold tier via fetch.
  //   2) Legacy blob — full results + filterResults inline; restored as-is.
  //      No migration: next save converts to tiered shape.
  useEffect(() => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      coldLoadSettledRef.current = true;
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      console.error('Failed to parse saved analyzer state:', e);
      coldLoadSettledRef.current = true;
      return;
    }

    // Adopt the hot blob's sessionId if present so subsequent saves write
    // back to the same cold-tier file.
    if (parsed.sessionId) sessionIdRef.current = parsed.sessionId;

    // Restore hot-tier fields synchronously. Legacy blobs carry full results
    // here; new blobs carry only finalRanking. Either way, this is what the
    // first render sees.
    if (parsed.results) setResults(parsed.results);
    restoreStage(parsed.results?.finalRanking);
    if (parsed.runLog) useAnalyzerStore.setState((state) => withRunLog(state, parsed.runLog));
    if (parsed.filterResults) {
      // Legacy blob has yes/maybe/no arrays; tiered blob has only counts.
      // Either way, reset transient progress fields so a refresh mid-run
      // doesn't strand the UI in an 'inProgress' state.
      setFilterResults({
        total: parsed.filterResults.total ?? 0,
        yes: parsed.filterResults.yes ?? [],
        maybe: parsed.filterResults.maybe ?? [],
        no: parsed.filterResults.no ?? [],
        inProgress: false,
        currentBatch: 0,
        totalBatches: 0,
      });
    }
    if (parsed.processingTiming) {
      const timing = { ...parsed.processingTiming };
      if (timing.startTime) timing.startTime = new Date(timing.startTime);
      if (timing.endTime) timing.endTime = new Date(timing.endTime);
      setProcessingTiming(timing);
    }
    if (parsed.testState) {
      // Revive Date fields — JSON round-trips them as ISO strings, and
      // ControlPanel calls `.toLocaleString()` expecting real Dates (on a
      // string that renders the raw ISO text).
      // A test run lives in the page, so none survives a reload. A blob saved
      // mid-run would otherwise restore "Testing..." with both test buttons
      // disabled until the user resets.
      const revivedTestState = {
        ...parsed.testState,
        dryRunInProgress: false,
        minimalTestInProgress: false,
      };
      for (const key of ['lastDryRunTime', 'lastMinimalTestTime']) {
        if (revivedTestState[key]) {
          const revived = new Date(revivedTestState[key]);
          revivedTestState[key] = Number.isNaN(revived.getTime()) ? null : revived;
        }
      }
      setTestState(revivedTestState);
    }
    if (parsed.notebookLM) {
      if (parsed.notebookLM.duration) {
        // Older sessions saved a minute count; map it onto a length preset.
        setPodcastDuration(resolvePodcastLength(parsed.notebookLM.duration));
      }
      if (parsed.notebookLM.model) {
        // The notebookLM model persists OUTSIDE config (hotEntry.notebookLM),
        // so migrateLegacyConfig never sees it.
        setNotebookLMModel(currentModelId(parsed.notebookLM.model, DEFAULT_MODEL_ID));
      }
      if (parsed.notebookLM.content) setNotebookLMContent(parsed.notebookLM.content);
    }
    if (parsed.password) {
      setPassword(parsed.password);
      setIsAuthenticated(true);
    }

    // Tiered blob with sessionId but missing heavy fields → fetch cold tier.
    // Detection: hot blob says sessionId + no allPapers/scoredPapers in
    // results. Legacy blobs always have allPapers if they have results, so
    // they don't trigger the fetch.
    const hotHasHeavy =
      (parsed.results?.allPapers?.length ?? 0) > 0 ||
      (parsed.results?.scoredPapers?.length ?? 0) > 0;
    if (parsed.sessionId && !hotHasHeavy) {
      fetchColdSession(parsed.sessionId, parsed.password).then((cold) => {
        coldLoadSettledRef.current = true;
        if (!cold) {
          // The adopted sessionId's on-disk file couldn't be read but may
          // still exist with heavy data — block empty-heavy cold POSTs from
          // overwriting it (see blockEmptyColdSaveRef above).
          blockEmptyColdSaveRef.current = true;
          return;
        }
        // The reader cleared the results while this GET was in flight.
        if (sessionIdRef.current !== parsed.sessionId) return;
        // A new run put its papers in place while this GET was in flight. A
        // run without papers yet, or a briefing written on request, still
        // needs the merge: the next save would write empty lists to the file.
        if (useAnalyzerStore.getState().results.allPapers?.length > 0) return;
        // The two tiers can hold different runs, because either save can fail.
        // The ranking on screen then stays with its own run, and the file with
        // the other one.
        if (parsed.results?.finalRanking?.length && parsed.results.runId !== cold.results?.runId) {
          blockEmptyColdSaveRef.current = true;
          return;
        }
        // Merge cold heavy fields into the existing hot finalRanking so
        // we don't overwrite it with whatever the cold tier had (cold may
        // be slightly stale if save was mid-flight at refresh time).
        // Spread `prev` and `cold.results` so non-canonical slice fields
        // (e.g. `failedPapers` from scoreAbstracts) survive the round-trip.
        setResults((prev) => ({
          ...(prev ?? {}),
          ...(cold.results ?? {}),
          // Without a ranking, the hot tier may name a run that saved nothing here.
          ...runInfoOf(cold.results),
          allPapers: cold.results?.allPapers ?? [],
          scoredPapers: cold.results?.scoredPapers ?? [],
          finalRanking: prev?.finalRanking?.length
            ? prev.finalRanking
            : (cold.results?.finalRanking ?? []),
        }));
        if (!parsed.results?.finalRanking?.length) restoreStage(cold.results?.finalRanking);
        if (cold.filterResults) {
          setFilterResults((prev) => ({
            total: cold.filterResults.total ?? prev.total ?? 0,
            yes: cold.filterResults.yes ?? [],
            maybe: cold.filterResults.maybe ?? [],
            no: cold.filterResults.no ?? [],
            inProgress: false,
            currentBatch: 0,
            totalBatches: 0,
          }));
        }
      });
    } else {
      // Legacy blob (heavy fields inline) or no sessionId — no cold fetch to
      // wait on; saving may proceed immediately.
      coldLoadSettledRef.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced save. A trailing 400ms debounce stops ~167 sequential
  // stringifies during a 500-paper filter batch loop.
  //
  // Two tiers per save:
  //   1) Hot (localStorage): buildHotEntry → safeSetItem. Stays under quota
  //      because allPapers/scoredPapers/full verdicts are excluded.
  //   2) Cold (filesystem): buildColdEntry → fire-and-forget POST. Best
  //      effort; failures log but don't disrupt the live run.
  const onColdSessionSavedRef = useRef(onColdSessionSaved);
  useEffect(() => {
    onColdSessionSavedRef.current = onColdSessionSaved;
  }, [onColdSessionSaved]);

  const onColdSaveFailedRef = useRef(onColdSaveFailed);
  useEffect(() => {
    onColdSaveFailedRef.current = onColdSaveFailed;
  }, [onColdSaveFailed]);

  // Cold saves all write the same file, so they run one at a time, and one
  // that a newer save has outdated stops. A retry of an older save could
  // otherwise land after the newer save and replace it.
  const coldSavesRef = useRef({ newest: 0, queue: Promise.resolve() });

  const hasResults =
    (results?.allPapers?.length ?? 0) > 0 ||
    (results?.scoredPapers?.length ?? 0) > 0 ||
    (results?.finalRanking?.length ?? 0) > 0 ||
    (filterResults?.yes?.length ?? 0) > 0 ||
    (filterResults?.maybe?.length ?? 0) > 0 ||
    (filterResults?.no?.length ?? 0) > 0;
  const hasStateToSave = hasResults || Boolean(password);

  // Writes the hot tier and returns the session id.
  const saveHotTier = () => {
    // Lazy session-id allocation. Subsequent saves reuse the same id so
    // the cold-tier file is overwritten in place rather than churning.
    if (!sessionIdRef.current) sessionIdRef.current = generateSessionId();
    const sessionId = sessionIdRef.current;

    // Hot tier — bounded blob, safe under localStorage quota. A mid-edit
    // '' from the Settings panel's integer inputs may be persisted here;
    // readInitialConfig repairs it on the next load (see
    // INTEGER_CONFIG_KEYS), so no save-side normalization is needed.
    const hotEntry = buildHotEntry({
      config,
      sessionId,
      runInfo: runInfoOf(results),
      runLog: runLogOf(useAnalyzerStore.getState()),
      finalRanking: results?.finalRanking,
      filterResults,
      processingTiming,
      testState,
      podcastDuration,
      notebookLMModel,
      notebookLMContent,
      password,
      isAuthenticated,
    });
    const ok = safeSetItem(STORAGE_KEY, JSON.stringify(hotEntry));
    if (!ok) {
      console.warn(
        '[useAnalyzerPersistence] localStorage quota exceeded; analyzer state could not be persisted (in-memory state preserved for this session)'
      );
    }
    return sessionId;
  };
  const saveHotTierRef = useRef(null);
  useEffect(() => {
    saveHotTierRef.current = saveHotTier;
  });

  // The run log changes more often than the results, and only the hot tier holds
  // it. Saved on its own, a new line posts no session file, and the error of a
  // failed post cannot start the next one.
  const errors = useAnalyzerStore((s) => s.processing.errors);
  const statusLog = useAnalyzerStore((s) => s.processing.statusLog);
  const refusals = useAnalyzerStore((s) => s.refusals);
  const skippedDueToRecaptcha = useAnalyzerStore((s) => s.skippedDueToRecaptcha);
  const synthesisError = useAnalyzerStore((s) => s.briefingUI.synthesisError);
  useEffect(() => {
    if (!hasStateToSave) return undefined;
    const timeout = setTimeout(() => saveHotTierRef.current(), SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timeout);
  }, [hasStateToSave, errors, statusLog, refusals, skippedDueToRecaptcha, synthesisError]);

  const saveTimeoutRef = useRef(null);
  useEffect(() => {
    if (!hasStateToSave) return undefined;

    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      const sessionId = saveHotTierRef.current();

      // Cold tier — full payload, only POSTed when there's actual results
      // worth shipping to disk. Skips empty saves (password-only changes
      // don't need a cold write). Best-effort.
      //
      // Reload-clobber gate (see coldLoadSettledRef): while the mount-time
      // cold load is unsettled, the heavy fields here are empty hot-tier
      // restores, not real run data — POSTing them would overwrite the
      // on-disk session. Skipping is safe: the cold GET's merge (or any later
      // state change) re-triggers this effect and the next save lands.
      const heavyEmpty =
        (results?.allPapers?.length ?? 0) === 0 &&
        (results?.scoredPapers?.length ?? 0) === 0 &&
        (filterResults?.yes?.length ?? 0) === 0 &&
        (filterResults?.maybe?.length ?? 0) === 0 &&
        (filterResults?.no?.length ?? 0) === 0;
      const coldSaveBlocked =
        !coldLoadSettledRef.current || (blockEmptyColdSaveRef.current && heavyEmpty);
      if (hasResults && isAuthenticated && password && !coldSaveBlocked) {
        // Real heavy data legitimately supersedes an adopted on-disk file
        // whose mount-time GET failed — lift the empty-save block.
        if (!heavyEmpty) blockEmptyColdSaveRef.current = false;
        const coldEntry = buildColdEntry({
          sessionId,
          results,
          filterResults,
          processingTiming,
        });
        // Capture both the timestamp AND the allPapers snapshot before the
        // fetch so they stay paired even if `results` mutates while the
        // request is in flight.
        const saveTimestamp = Date.now();
        const papersSnapshot = results?.allPapers ?? [];
        const coldSaves = coldSavesRef.current;
        const saveNumber = ++coldSaves.newest;
        const save = async () => {
          const { saved, error } = await postWithRetry(
            '/api/sessions',
            { password, entry: coldEntry },
            {
              label: '[useAnalyzerPersistence] cold session POST',
              isStale: () => saveNumber !== coldSaves.newest,
            }
          );
          if (saved) {
            const cb = onColdSessionSavedRef.current;
            if (cb) cb(papersSnapshot, saveTimestamp);
            return;
          }
          if (!error) return;
          // All retries exhausted — the heavy run data lives only on disk, so
          // a refresh now loses it. Surface a visible, non-blocking warning.
          console.warn(
            '[useAnalyzerPersistence] cold session POST failed after all retries; run data not durably saved'
          );
          const onFail = onColdSaveFailedRef.current;
          if (onFail) {
            onFail(
              'Session results could not be saved to disk, so they will be lost if you refresh. ' +
                'Try again, or reduce "Papers to Analyze" if this run is unusually large.'
            );
          }
        };
        // Also after a failure: one save must not hold up the next.
        coldSaves.queue = coldSaves.queue.then(save, save);
      }
    }, SAVE_DEBOUNCE_MS);

    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
    };
  }, [
    config,
    hasStateToSave,
    hasResults,
    results,
    filterResults,
    processingTiming,
    testState,
    podcastDuration,
    notebookLMModel,
    notebookLMContent,
    password,
    isAuthenticated,
  ]);

  // After "Clear results": the next save starts a new session file. Under the
  // old id, a reload would load the cleared results from disk again.
  const startNewSession = useCallback(() => {
    sessionIdRef.current = null;
  }, []);
  return { startNewSession };
}
