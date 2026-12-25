// Zustand store for ArxivAnalyzer state. The store is independently
// testable, the pipeline reads from it directly via
// useAnalyzerStore.getState(), and no React Context provider is needed.

import { create } from 'zustand';
import { DEFAULT_MODEL_ID } from '../utils/models.js';
import { DEFAULT_PODCAST_LENGTH } from '../lib/notebooklm/podcastLength.js';

// Initial state factory — called from tests to reset between cases,
// and used once at store creation. Separated so the test harness can
// reset without re-importing the module.
export function initialState() {
  return {
    // --- processing slice ---
    // `errors` holds real failures. `statusLog` holds informational
    // progress messages (fetching, retry attempts, stage completions).
    // Both are timestamped on insertion by their respective actions.
    processing: {
      stage: 'idle',
      progress: { current: 0, total: 0 },
      errors: [],
      statusLog: [],
      isRunning: false,
      isPaused: false,
    },
    // --- results slice ---
    results: {
      allPapers: [],
      scoredPapers: [],
      finalRanking: [],
    },
    // --- filterResults slice ---
    filterResults: {
      total: 0,
      yes: [],
      maybe: [],
      no: [],
      inProgress: false,
      currentBatch: 0,
      totalBatches: 0,
    },
    // --- processingTiming slice ---
    processingTiming: {
      startTime: null,
      endTime: null,
      duration: null,
    },
    // --- testState slice ---
    testState: {
      dryRunCompleted: false,
      dryRunInProgress: false,
      minimalTestInProgress: false,
      lastDryRunTime: null,
      lastMinimalTestTime: null,
    },
    // --- notebookLM slice ---
    notebookLM: {
      podcastDuration: DEFAULT_PODCAST_LENGTH,
      notebookLMModel: DEFAULT_MODEL_ID,
      notebookLMStatus: '',
      notebookLMContent: null,
      notebookLMGenerating: false,
    },

    // --- podcast slice (session-only) ---
    // Lives here and not in the card so that leaving the briefing view while
    // an episode is being made keeps its progress, and can't start a second.
    podcast: {
      busyId: null, // id of the briefing being worked on
      status: '',
      error: null, // { briefingId, message }
      sent: null, // { briefingId, ...result }: the last notebook filled
    },

    // --- briefingUI slice ---
    briefingUI: {
      synthesizing: false,
      synthesisError: null,
      briefingCheckResult: null,
      briefingStage: null,
      quickSummariesById: {},
      fullReportsById: {},
    },
    // --- auth slice (password + isAuthenticated) ---
    // NOTE: unlike other slices, these are FLAT top-level keys (not
    // wrapped in an `auth: {...}` object). Consumers should
    // read them as `useAnalyzerStore((s) => s.password)`, NOT
    // `useAnalyzerStore((s) => s.auth.password)`.
    password: '',
    isAuthenticated: false,
    // --- reactContext slice ---
    // Mirror of React-hook-derived values (profile, currentBriefing,
    // feedback, config) that the pipeline needs to read but which don't
    // live in the store naturally. ArxivAnalyzer publishes these via a
    // useEffect on every render.
    reactContext: {
      profile: null,
      currentBriefing: null,
      feedback: null,
      config: null,
      saveBriefing: null,
      briefingHistory: null,
      // Paper-dedupe inputs republished by App.jsx (owned by useSeenPapers).
      // seenPapersIndex is a plain {arxivId → ISO date} object, pruned to a
      // 90-day rolling window. seenPapersReady is false during the one-time
      // migration on first mount; pipeline.fetchPapers treats !ready as
      // "no-op + status hint" rather than "no duplicates exist".
      seenPapersIndex: {},
      seenPapersReady: false,
    },
    // --- costTracking slice ---
    // Per-stage token usage accumulated from live API responses during a run.
    // Keys of byStage are stage ids (filter, scoring, postProcessing, pdf,
    // quickSummary, briefing); each value is { model, tokensIn, tokensOut,
    // cacheReadTok, calls }. Cost is computed at render time from registry
    // pricing (lib/analyzer/costEstimate.js). Stays empty on dry runs — mock
    // calls report no usage — so the UI shows nothing rather than $0.00.
    // Reset at every run start.
    costTracking: {
      byStage: {},
    },
    // --- skippedDueToRecaptcha slice ---
    // Per-run aggregation of papers whose PDF download hit reCAPTCHA when
    // Playwright is unavailable. The pipeline pushes an entry here for each
    // such paper and continues the run (the paper stays in results with
    // `pdfAnalysisSkipReason: 'recaptcha-no-playwright'`). Cleared on every
    // new run-start. Consumed by PlaywrightNotice (per-paper in the
    // ProgressTimeline) and ReCaptchaSummaryCard (end-of-run summary).
    skippedDueToRecaptcha: [],
    // --- refusals slice ---
    // Per-run aggregation of calls a provider's safety classifier declined
    // (HTTP 422 + CONTENT_REFUSAL). Same shape of contract as
    // skippedDueToRecaptcha: the pipeline records an entry and continues
    // under the default 'skip' policy, so an unattended run isn't killed by
    // one declined paper. Cleared at every run start. Consumed by
    // RefusalSummaryCard (end-of-run) and ProgressTimeline (per-stage).
    //
    // `stage` is the pipeline stage id (filter/scoring/postProcessing/pdf/
    // briefing) and `scope` describes what was lost — a paper title, or a
    // batch label when the refusal took out a whole batch.
    refusals: [],
  };
}

// Small helper: accept either a patch object or a functional updater
// and produce the next slice value. Matches the React useState
// setter API so existing call sites migrate with minimal changes.
function applyPatch(currentSlice, updater) {
  if (typeof updater === 'function') {
    return updater(currentSlice);
  }
  return { ...currentSlice, ...updater };
}

export const useAnalyzerStore = create((set) => ({
  ...initialState(),

  // --- processing slice actions ---
  setProcessing: (updater) =>
    set((state) => ({ processing: applyPatch(state.processing, updater) })),
  addError: (message) =>
    set((state) => ({
      processing: {
        ...state.processing,
        errors: [...state.processing.errors, `[${new Date().toLocaleTimeString()}] ${message}`],
      },
    })),
  addStatus: (message) =>
    set((state) => ({
      processing: {
        ...state.processing,
        statusLog: [
          ...state.processing.statusLog,
          `[${new Date().toLocaleTimeString()}] ${message}`,
        ],
      },
    })),

  // --- results slice actions ---
  setResults: (updater) => set((state) => ({ results: applyPatch(state.results, updater) })),
  // Full REPLACEMENT of the results slice (setResults merges object patches,
  // so a partial object can never remove keys). Run-added keys outside the
  // initial shape (availablePapers, failedPapers, allAnalyzedPapers) are
  // dropped entirely — call this from Reset and at run-start so stale data
  // can't leak across resets and runs.
  resetResults: () => set({ results: initialState().results }),

  // --- filterResults slice actions ---
  setFilterResults: (updater) =>
    set((state) => ({ filterResults: applyPatch(state.filterResults, updater) })),
  // Full replacement with the empty buckets. Called at the same first-success
  // point as resetResults (not at run start), so a run stopped or failed
  // during the Stage 1 fetch leaves the previous run's buckets on screen.
  resetFilterResults: () => set({ filterResults: initialState().filterResults }),

  // --- processingTiming slice actions ---
  setProcessingTiming: (updater) =>
    set((state) => ({ processingTiming: applyPatch(state.processingTiming, updater) })),

  // --- testState slice actions ---
  setTestState: (updater) => set((state) => ({ testState: applyPatch(state.testState, updater) })),

  // --- notebookLM slice actions (per-field to mirror current useState shape) ---
  setPodcastDuration: (value) =>
    set((state) => ({ notebookLM: { ...state.notebookLM, podcastDuration: value } })),
  setNotebookLMModel: (value) =>
    set((state) => ({ notebookLM: { ...state.notebookLM, notebookLMModel: value } })),
  setNotebookLMStatus: (value) =>
    set((state) => ({ notebookLM: { ...state.notebookLM, notebookLMStatus: value } })),
  setNotebookLMContent: (value) =>
    set((state) => ({ notebookLM: { ...state.notebookLM, notebookLMContent: value } })),
  setNotebookLMGenerating: (value) =>
    set((state) => ({ notebookLM: { ...state.notebookLM, notebookLMGenerating: value } })),
  patchPodcast: (patch) => set((state) => ({ podcast: { ...state.podcast, ...patch } })),

  // --- briefingUI slice actions ---
  setSynthesizing: (value) =>
    set((state) => ({ briefingUI: { ...state.briefingUI, synthesizing: value } })),
  setSynthesisError: (value) =>
    set((state) => ({ briefingUI: { ...state.briefingUI, synthesisError: value } })),
  setBriefingCheckResult: (value) =>
    set((state) => ({ briefingUI: { ...state.briefingUI, briefingCheckResult: value } })),
  setBriefingStage: (value) =>
    set((state) => ({ briefingUI: { ...state.briefingUI, briefingStage: value } })),
  setQuickSummariesById: (value) =>
    set((state) => ({ briefingUI: { ...state.briefingUI, quickSummariesById: value } })),
  setFullReportsById: (value) =>
    set((state) => ({ briefingUI: { ...state.briefingUI, fullReportsById: value } })),

  // --- auth slice actions ---
  setPassword: (value) => set({ password: value }),
  setIsAuthenticated: (value) => set({ isAuthenticated: value }),

  // --- reactContext slice actions ---
  setReactContext: (updater) =>
    set((state) => ({ reactContext: applyPatch(state.reactContext, updater) })),

  // --- costTracking slice actions ---
  // Accumulate one API response's token usage into a stage's running totals.
  // The model is recorded on first write (and kept thereafter) so render-time
  // pricing matches the model that actually ran, even if config changes later.
  addStageUsage: (stage, model, usage) =>
    set((state) => {
      const prev = state.costTracking.byStage[stage] ?? {
        model,
        tokensIn: 0,
        tokensOut: 0,
        cacheReadTok: 0,
        calls: 0,
      };
      return {
        costTracking: {
          ...state.costTracking,
          byStage: {
            ...state.costTracking.byStage,
            [stage]: {
              model: prev.model ?? model,
              tokensIn: prev.tokensIn + (usage?.tokensIn ?? 0),
              tokensOut: prev.tokensOut + (usage?.tokensOut ?? 0),
              cacheReadTok: prev.cacheReadTok + (usage?.cacheReadTok ?? 0),
              calls: prev.calls + 1,
            },
          },
        },
      };
    }),
  resetCostTracking: () => set({ costTracking: initialState().costTracking }),

  // --- skippedDueToRecaptcha slice actions ---
  addSkippedDueToRecaptcha: (paper) =>
    set((state) => ({
      skippedDueToRecaptcha: [
        ...state.skippedDueToRecaptcha,
        {
          id: paper.id,
          arxivId: paper.arxivId,
          title: paper.title,
        },
      ],
    })),
  clearSkippedDueToRecaptcha: () => set({ skippedDueToRecaptcha: [] }),

  // --- refusals slice actions ---
  addRefusal: (entry) =>
    set((state) => ({
      refusals: [
        ...state.refusals,
        {
          stage: entry.stage ?? 'unknown',
          scope: entry.scope ?? '',
          provider: entry.provider ?? 'llm',
          model: entry.model ?? null,
          category: entry.category ?? 'unknown',
          raw: entry.raw ?? null,
        },
      ],
    })),
  clearRefusals: () => set({ refusals: [] }),

  // --- MS (manuscript-review / score-review gate) slices ---
  // msStarredIds: papers the user explicitly wants included in Stage 4 PDF
  //   analysis even if they fall outside the top-N window.
  // msDismissedIds: papers the user wants excluded from Stage 4 even if
  //   they are inside the top-N window.
  // Both are Sets of arxivId strings. msAddStar/msAddDismiss toggle (calling
  // twice on the same id removes it) and automatically clear the opposing set
  // entry so a paper can't be both starred and dismissed simultaneously.
  msStarredIds: new Set(),
  msDismissedIds: new Set(),

  msAddStar: (id) =>
    set((state) => {
      const next = new Set(state.msStarredIds);
      const nextDismissed = new Set(state.msDismissedIds);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
        nextDismissed.delete(id);
      }
      return { msStarredIds: next, msDismissedIds: nextDismissed };
    }),

  msAddDismiss: (id) =>
    set((state) => {
      const next = new Set(state.msDismissedIds);
      const nextStarred = new Set(state.msStarredIds);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
        nextStarred.delete(id);
      }
      return { msStarredIds: nextStarred, msDismissedIds: next };
    }),

  msClear: () => set({ msStarredIds: new Set(), msDismissedIds: new Set() }),

  // --- reset (primarily for tests) ---
  // Explicit reset action. Calling set() with an object shallow-merges
  // the data keys, preserving action identities — so the store is
  // restored to pristine data values without losing any setters.
  // Tests should call this in beforeEach rather than setState(initialState())
  // directly, so test isolation does not depend on the structural
  // coincidence that initialState() happens to cover every top-level key.
  //
  // resetStore does NOT clear msStarredIds / msDismissedIds because they're
  // not in initialState() — they're transient run-scoped UI state. The
  // explicit `msClear()` action is the reset path, invoked at startProcessing
  // entry in lib/analyzer/pipeline.js. If a future caller needs full state
  // reset including MS selections, call resetStore() followed by msClear().
  resetStore: () => set(initialState()),
}));
