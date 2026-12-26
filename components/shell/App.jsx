// components/shell/App.jsx
// Root application shell — replaces ArxivAnalyzer as the top-level component.
// Owns all state management (hooks, store, pipeline, persistence) and renders
// a sidebar + main-area layout instead of the old vertical scroll stack.

import { Lock } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isAbortError } from '../../lib/abort.js';
import { localDateStr } from '../../lib/dates.js';
import { DEFAULT_MODEL_ID, MODEL_REGISTRY } from '../../utils/models';
import { runBriefingGeneration } from '../../lib/analyzer/briefingClient.js';
import { buildGenerationMetadata } from '../../lib/analyzer/generationMetadata.js';
import { exportAnalysisReport } from '../../lib/analyzer/exportReport.js';
import { judgedPapers } from '../../lib/analyzer/judgedPapers.js';
import { MockAPITester } from '../../lib/analyzer/mockApi.js';
import { createAnalysisPipeline } from '../../lib/analyzer/pipeline.js';
import { briefingStamp, resultsStamp, runKey } from '../../lib/analyzer/runInfo.js';
import { isTestRunEntry } from '../../lib/briefing/buildIndexEntry.js';
import {
  forgetStoredPassword,
  readInitialConfig,
  useAnalyzerPersistence,
} from '../../hooks/useAnalyzerPersistence.js';
import { useAnalyzerStore } from '../../stores/analyzerStore.js';
import { useGateTitle } from '../../hooks/useGateTitle.js';
import { useProfile } from '../../hooks/useProfile.js';
import { useBriefing } from '../../hooks/useBriefing.js';
import { buildReactionIndex, samePartition, useFeedback } from '../../hooks/useFeedback.js';
import { useSeenPapers } from '../../hooks/useSeenPapers.js';
import { useAutoProposals } from '../../hooks/useAutoProposals.js';
import { runProposalRound } from '../../lib/profile/runProposalRound.js';
import { longGap } from '../../lib/arxiv/coverage.js';
import { papersFromBriefing } from '../../lib/seenPapers/papersFromBriefing.js';
import Sidebar from './Sidebar.jsx';
import MobileTopBar from './MobileTopBar.jsx';
import MainArea from './MainArea.jsx';
import ShellNotice from './ShellNotice.jsx';
import SuggestDialog from '../profile/SuggestDialog.jsx';
import RankedPaperCard from '../results/RankedPaperCard.jsx';
import { briefingPaperSummary } from '../briefing/PaperCard.jsx';

const scopedNotesOn = (events, stamp) =>
  events.filter(
    (e) =>
      e.type === 'scoped-feedback' &&
      runKey(e) === runKey(stamp) &&
      samePartition(e, stamp.testMode)
  );

// Views that a finished briefing may replace.
const AUTO_SWITCH_VIEWS = new Set(['pipeline', 'welcome']);

// Main Application Shell
export default function App() {
  const [config, setConfig] = useState(readInitialConfig);
  const [showSuggestDialog, setShowSuggestDialog] = useState(false);

  // activeView: 'welcome' | 'profile' | 'settings' | 'pipeline' | 'briefing:<date>'
  const [activeView, setActiveView] = useState('welcome');

  // Mobile off-canvas drawer (< 768px — see shell.css). The state lives here
  // because App owns the shell markup (top bar + scrim + sidebar) and the
  // nav-selection path that must close the drawer. On desktop the drawer
  // classes are inert, so this state has no visual effect ≥768px.
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const openMobileSidebar = useCallback(() => setMobileSidebarOpen(true), []);
  const closeMobileSidebar = useCallback(() => setMobileSidebarOpen(false), []);
  // Selecting any nav item (view entry or briefing) closes the drawer.
  const handleSelectView = useCallback((view) => {
    setActiveView(view);
    setMobileSidebarOpen(false);
  }, []);

  // Briefing (Phase 1) state
  const {
    profile,
    updateProfile,
    updateNotes,
    recordSuggestionOutcome,
    revertToRevision,
    clearHistory,
    migrationNotice,
    dismissMigrationNotice,
    profiles,
    activeProfileName,
    saveAs,
    switchTo,
    deleteProfile,
    renameProfile,
  } = useProfile({ scoringCriteria: config.scoringCriteria });
  const autoProposals = useAutoProposals(activeProfileName);
  const renameProposals = autoProposals.renameProfile;
  const handleRenameProfile = useCallback(
    (from, to) => {
      renameProfile(from, to);
      renameProposals(from, to);
    },
    [renameProfile, renameProposals]
  );
  const dropProposals = autoProposals.dropProfile;
  const handleDeleteProfile = useCallback(
    (name) => {
      deleteProfile(name);
      dropProposals(name);
    },
    [deleteProfile, dropProposals]
  );
  // Read password before useBriefing so it can be passed in; the store read
  // is cheap and this is a render-time closure.
  const password = useAnalyzerStore((s) => s.password);
  // Until login the store holds what the reader has typed so far. The hooks that
  // load data as soon as they have a password must not send it.
  const isAuthenticated = useAnalyzerStore((s) => s.isAuthenticated);
  const checkedPassword = isAuthenticated ? password : '';
  const seenPapers = useSeenPapers({ password: checkedPassword });
  const { recordRun: recordSeenRun } = seenPapers;

  // Papers count as seen, and the covered announcement date advances, once
  // their briefing is on disk. A briefing that could not be saved leaves both
  // alone, so the next run brings its papers again. Anchoring the index to
  // stored briefings also keeps aborted runs out of it (see
  // lib/seenPapers/papersFromBriefing.js).
  const recordStoredBriefing = useCallback(
    (entry) => {
      try {
        const papers = papersFromBriefing(entry);
        if (papers.length === 0) return;
        // Read the briefing's logical YYYY-MM-DD as UTC midnight (trailing
        // 'Z'), NOT local. recordRun re-serializes the timestamp via UTC
        // toISOString(), and the migration path takes entry.date itself.
        // Parsing as LOCAL here would, in UTC+ timezones, push the epoch ms
        // back into the previous UTC day → the live path and a migration
        // rebuild would disagree on firstSeenDate, and every card of the
        // briefing would be badged as seen.
        recordSeenRun(
          papers,
          new Date(`${entry.date}T00:00:00Z`).getTime(),
          entry.generationMetadata?.coverage?.through
        );
      } catch (err) {
        console.warn('[App] recording the papers of a saved briefing failed:', err);
      }
    },
    [recordSeenRun]
  );

  const {
    current: currentBriefing,
    history: briefingHistory,
    saveBriefing,
    deleteBriefing,
    forgetBriefing,
    toggleArchive,
    loadBriefing,
    unsaved: unsavedBriefings,
    saveError: briefingSaveError,
    retryingUnsaved,
    retryUnsaved,
  } = useBriefing({ password: checkedPassword, onStored: recordStoredBriefing });
  const feedback = useFeedback();

  // Reverting to a revision undoes every change made to this profile at or
  // after it, so the feedback status goes back with the text.
  const { undoIncorporation } = feedback;
  const revisions = profile?.revisions;
  const handleRevertToRevision = useCallback(
    (createdAt) => {
      const now = Date.now();
      const isOwn = (r) => !r.profileName || r.profileName === activeProfileName;
      const undone = (revisions ?? [])
        .filter((r) => isOwn(r) && r.createdAt >= createdAt)
        .map((r) => r.createdAt);
      revertToRevision(createdAt, now);
      undoIncorporation(undone, now);
    },
    [revisions, activeProfileName, revertToRevision, undoIncorporation]
  );

  // Resolve the active briefing entry. Current briefing returns synchronously
  // via loadBriefing's fast path; archived briefings trigger an async fetch
  // from the filesystem tier. Sidebar list + search still render from the
  // lightweight index in `briefingHistory`. selectedStatus distinguishes the
  // pre-fetch / in-flight 'loading' state from 'not-found' (the index lists a
  // briefing whose disk file is missing) and from 'error' (the file may be
  // healthy, but the request failed), which offers another try.
  // The fetch result carries the id it was for, and both values derive from
  // comparing it with the id in view, so a view switch needs no reset.
  const viewedBriefingId =
    activeView?.startsWith('briefing:') || activeView?.startsWith('pipeline:')
      ? activeView.slice(activeView.indexOf(':') + 1)
      : null;
  const [loadedBriefing, setLoadedBriefing] = useState({ id: null, entry: null, error: null });
  const [loadAttempt, setLoadAttempt] = useState(0);
  useEffect(() => {
    if (!viewedBriefingId) return;
    let cancelled = false;
    const finish = (entry, error = null) => {
      if (!cancelled) setLoadedBriefing({ id: viewedBriefingId, entry, error });
    };
    loadBriefing(viewedBriefingId).then(finish, (err) => {
      console.warn('[App] failed to load briefing', viewedBriefingId, err);
      finish(null, err.message);
    });
    return () => {
      cancelled = true;
    };
  }, [viewedBriefingId, loadBriefing, loadAttempt]);
  const retryLoadBriefing = useCallback(() => {
    setLoadedBriefing({ id: null, entry: null, error: null });
    setLoadAttempt((n) => n + 1);
  }, []);
  const loadedIsViewed = viewedBriefingId !== null && loadedBriefing.id === viewedBriefingId;
  const selectedEntry = loadedIsViewed ? loadedBriefing.entry : null;
  const selectedError = loadedIsViewed ? loadedBriefing.error : null;
  let selectedStatus = 'idle';
  if (viewedBriefingId) {
    if (!loadedIsViewed) selectedStatus = 'loading';
    else if (selectedEntry) selectedStatus = 'loaded';
    else selectedStatus = selectedError === null ? 'not-found' : 'error';
  }

  // The newest briefing, while the reader is on a page that it did not
  // replace and has not opened it yet.
  const [readyBriefingId, setReadyBriefingId] = useState(null);
  if (readyBriefingId !== null && readyBriefingId === viewedBriefingId) setReadyBriefingId(null);

  // Phase 1.5: draft-vs-committed profile editing.
  const [draftContent, setDraftContent] = useState(profile?.content ?? '');
  const [lastSyncedContent, setLastSyncedContent] = useState(profile?.content ?? '');
  if ((profile?.content ?? '') !== lastSyncedContent) {
    setDraftContent(profile?.content ?? '');
    setLastSyncedContent(profile?.content ?? '');
  }

  const abortControllerRef = useRef(null);
  const pauseRef = useRef(false);
  const mockAPITesterRef = useRef(null);

  // Read state from the Zustand store.
  const processing = useAnalyzerStore((s) => s.processing);
  const results = useAnalyzerStore((s) => s.results);
  const filterResults = useAnalyzerStore((s) => s.filterResults);
  const processingTiming = useAnalyzerStore((s) => s.processingTiming);
  const testState = useAnalyzerStore((s) => s.testState);

  // Flip the tab title while the pipeline waits at a review gate; restores
  // the previous title when processing resumes or ends.
  useGateTitle(processing.stage);
  // What a reader on another page has to know about the run.
  const isGateWaiting = processing.stage.endsWith('-review');
  const errorCount = processing.errors.length;
  const [seenErrorCount, setSeenErrorCount] = useState(0);
  useEffect(() => {
    if (activeView === 'pipeline' || errorCount < seenErrorCount) setSeenErrorCount(errorCount);
  }, [activeView, errorCount, seenErrorCount]);
  let pipelineNeeds = null;
  if (activeView !== 'pipeline') {
    if (isGateWaiting) pipelineNeeds = 'The run is waiting for your review.';
    else if (errorCount <= seenErrorCount) pipelineNeeds = null;
    else if (errorCount === 1) pipelineNeeds = 'The Pipeline page shows an error.';
    else if (errorCount > 1) pipelineNeeds = `The Pipeline page shows ${errorCount} errors.`;
  }

  // MS (score-review gate) state.
  const msStarredIds = useAnalyzerStore((s) => s.msStarredIds);
  const msDismissedIds = useAnalyzerStore((s) => s.msDismissedIds);
  const msAddStar = useAnalyzerStore((s) => s.msAddStar);
  const msAddDismiss = useAnalyzerStore((s) => s.msAddDismiss);

  const {
    podcastDuration,
    notebookLMModel,
    notebookLMStatus,
    notebookLMContent,
    notebookLMGenerating,
  } = useAnalyzerStore((s) => s.notebookLM);
  const { synthesizing, synthesisError, briefingCheckResult, briefingStage } = useAnalyzerStore(
    (s) => s.briefingUI
  );

  // Actions — stable identity, no selector needed.
  const {
    setProcessing,
    setResults,
    resetResults,
    setFilterResults,
    setProcessingTiming,
    setTestState,
    setPodcastDuration,
    setNotebookLMModel,
    setNotebookLMContent,
    setSynthesizing,
    setSynthesisError,
    setBriefingCheckResult,
    setBriefingStage,
    setPassword,
    setIsAuthenticated,
    addError,
    addStatus,
    setReactContext,
    clearSkippedDueToRecaptcha,
    clearRefusals,
    resetCostTracking,
    msClear,
  } = useAnalyzerStore.getState();

  // Pipeline — reads state from the Zustand store. Only React refs are
  // passed as closure args, and it reads them only while a run is going,
  // never during render; the refs rule can't see inside the factory.
  // A lazy initializer, not useMemo: the pipeline must be built exactly once,
  // and React may discard a memoized value.
  // eslint-disable-next-line react-hooks/refs
  const [pipeline] = useState(() =>
    createAnalysisPipeline({
      abortControllerRef,
      pauseRef,
      mockAPITesterRef,
    })
  );

  // The latest state an automatic proposal round reads: saveBriefingAndSwitch
  // runs it long after the render that defined it.
  const proposalInputsRef = useRef(null);
  // What the pipeline calls with a finished briefing: save it, bring it to the
  // reader, and maybe prepare profile proposals.
  const saveBriefingAndSwitch = async (date, briefing, metadata, options) => {
    // saveBriefing resolves to the id after the disk write; an unresolved
    // Promise here would produce `briefing:[object Promise]`.
    const newId = await saveBriefing(date, briefing, metadata, options);
    // A switch would discard a comment that is still being written, wherever
    // the focus is. The page then stays, under a notice that links to the briefing.
    const hasText = [...document.querySelectorAll('.shell-main textarea')].some((t) =>
      t.value.trim()
    );
    setActiveView((view) => (AUTO_SWITCH_VIEWS.has(view) && !hasText ? `briefing:${newId}` : view));
    setReadyBriefingId(newId);
    // After a real briefing, maybe prepare profile proposals for the reader
    // (lib/profile/runProposalRound.js): one briefing-model call when the
    // pending feedback adds up; nothing changes until the reader accepts.
    const inputs = proposalInputsRef.current;
    if (
      !isTestRunEntry({ generationMetadata: metadata }) &&
      inputs?.config?.autoProposals !== false
    ) {
      runProposalRound({ ...inputs, briefingDate: date, addStatus }).catch((err) => {
        console.warn('[App] automatic proposals failed:', err);
        addStatus(`⚠️ Could not prepare profile proposals: ${err.message}`);
      });
    }
    return newId;
  };
  // Refreshed after every commit rather than during render; the pipeline
  // calls it long after mount.
  const saveBriefingAndSwitchRef = useRef(null);
  useEffect(() => {
    saveBriefingAndSwitchRef.current = saveBriefingAndSwitch;
  });
  const stableSaveBriefingAndSwitch = useCallback(
    (date, briefing, metadata, options) =>
      saveBriefingAndSwitchRef.current(date, briefing, metadata, options),
    []
  );

  // Publish React-hook values into the store's reactContext slice so
  // the pipeline can read them via store().reactContext.
  useEffect(() => {
    setReactContext({
      profile,
      currentBriefing,
      feedback,
      config,
      saveBriefing: stableSaveBriefingAndSwitch,
      briefingHistory,
      seenPapersIndex: seenPapers.index,
      seenPapersReady: seenPapers.ready,
      recordCovered: (covered, papers) =>
        recordSeenRun(papers, Date.parse(`${localDateStr()}T00:00:00Z`), covered),
    });
  }, [
    profile,
    currentBriefing,
    feedback,
    config,
    stableSaveBriefingAndSwitch,
    briefingHistory,
    seenPapers.index,
    seenPapers.ready,
    recordSeenRun,
    setReactContext,
  ]);

  const { startNewSession } = useAnalyzerPersistence({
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
    setResults,
    setFilterResults,
    setProcessingTiming,
    setTestState,
    setPodcastDuration,
    setNotebookLMModel,
    setNotebookLMContent,
    setPassword,
    setIsAuthenticated,
    // Surface a visible, non-blocking warning when the cold-tier session POST
    // fails on every retry — otherwise heavy run data (allPapers / scoredPapers
    // / full verdicts, which live ONLY on disk) is silently lost on refresh.
    // addError renders in the prominent red banner above the run controls.
    onColdSaveFailed: addError,
  });

  // Default activeView: the current briefing, or the newest real one when the
  // current one is from a test run; else welcome.
  // Runs only on mount (and when currentBriefing identity changes from null
  // to populated, e.g. after localStorage hydration).
  const initialViewSet = useRef(false);
  useEffect(() => {
    if (initialViewSet.current || !currentBriefing?.id) return;
    initialViewSet.current = true;
    const landing = isTestRunEntry(currentBriefing)
      ? briefingHistory.find((b) => !isTestRunEntry(b))
      : currentBriefing;
    if (landing) {
      // After hydration on purpose: the server renders the welcome view, so
      // picking the stored briefing during render would mismatch its HTML.
      // Another view means that the reader chose it before the first briefing.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setActiveView((view) => (view === 'welcome' ? `briefing:${landing.id}` : view));
    }
  }, [currentBriefing, briefingHistory]);

  const { startProcessing, runDryRunTest, runMinimalTest, generateNotebookLM, skipRemainingGates } =
    pipeline;

  // --- Auth handlers ---
  // In-flight guard: handleAuth is async, so without this a double submit
  // (button + Enter, or rapid clicks) fires overlapping requests.
  const [authing, setAuthing] = useState(false);
  const [authError, setAuthError] = useState('');
  const handleAuth = async (e) => {
    e.preventDefault();
    if (authing) return;
    if (!password.trim()) {
      setAuthError('Please enter a password');
      return;
    }

    setAuthing(true);
    setAuthError('');
    try {
      const response = await fetch('/api/score-abstracts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          papers: [],
          scoringCriteria: '',
          password: password,
        }),
      });

      if (response.status === 401) {
        setAuthError('Invalid password. After several wrong tries, wait a few seconds first.');
        return;
      }
      if (!response.ok) {
        const reason = (await response.json().catch(() => null))?.error;
        setAuthError(reason ? `Authentication failed: ${reason}` : 'Authentication failed');
        return;
      }

      setIsAuthenticated(true);
    } catch {
      setAuthError('Authentication failed');
    } finally {
      setAuthing(false);
    }
  };

  const handleLogout = useCallback(() => {
    setIsAuthenticated(false);
    setPassword('');
    forgetStoredPassword(config);
  }, [setIsAuthenticated, setPassword, config]);

  // --- Pipeline control handlers ---
  // All useCallback'd with store-action deps only (stable identities from
  // getState()), so the memoized MainArea doesn't see fresh function props
  // on every render. Live values (processing.isRunning etc.) are read from
  // the store at call time instead of being closed over.

  // After a long break Start asks first: longGap()'s answer while the
  // reader chooses between every missed announcement and the newest one.
  const [catchUpGap, setCatchUpGap] = useState(null);
  const startRun = useCallback(
    (options) => {
      setCatchUpGap(null);
      startProcessing(false, false, options);
    },
    [startProcessing]
  );
  const handleStart = useCallback(() => {
    const { processing: live, reactContext } = useAnalyzerStore.getState();
    if (live?.isRunning) return;
    const gap = longGap(reactContext.seenPapersIndex);
    if (gap) setCatchUpGap(gap);
    else startRun();
  }, [startRun]);
  const catchUp = useMemo(
    () =>
      catchUpGap && {
        gap: catchUpGap,
        onStartAll: () => startRun(),
        onStartLatest: () => startRun({ latestOnly: true }),
        onCancel: () => setCatchUpGap(null),
      },
    [catchUpGap, startRun]
  );

  // Sidebar "+ New Briefing": show the pipeline view (the run's progress and
  // gates live there; from Welcome or a briefing the click used to look like
  // it did nothing) and dismiss the mobile drawer so it isn't hidden.
  const handleNewBriefing = useCallback(() => {
    setMobileSidebarOpen(false);
    setActiveView('pipeline');
    handleStart();
  }, [handleStart]);

  const handlePause = useCallback(() => {
    pauseRef.current = true;
    setProcessing((prev) => ({ ...prev, isPaused: true }));
  }, [setProcessing]);

  const handleResume = useCallback(() => {
    pauseRef.current = false;
    setProcessing((prev) => ({ ...prev, isPaused: false }));
  }, [setProcessing]);

  // While a briefing is written on request, the stage to go back to: the
  // results view depends on it. Null during a pipeline run.
  const stageBeforeWritingRef = useRef(null);

  const handleStop = useCallback(() => {
    console.log('Stop button clicked - aborting all operations');

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      console.log('Abort signal sent');
    }

    pauseRef.current = false;

    const stage = stageBeforeWritingRef.current ?? 'idle';
    stageBeforeWritingRef.current = null;
    setProcessing((prev) => ({ ...prev, isRunning: false, isPaused: false, stage }));

    setTestState((prev) => ({
      ...prev,
      dryRunInProgress: false,
      minimalTestInProgress: false,
    }));

    addStatus('Operation stopped by user');
  }, [setProcessing, setTestState, addStatus]);

  const handleReset = useCallback(() => {
    handleStop();
    // Full slice replacement — setResults merges patches, so a partial
    // object here would leave run-added keys (availablePapers, failedPapers,
    // allAnalyzedPapers) alive across the reset.
    resetResults();
    setFilterResults({
      total: 0,
      yes: [],
      maybe: [],
      no: [],
      inProgress: false,
      currentBatch: 0,
      totalBatches: 0,
    });
    setProcessing({
      stage: 'idle',
      progress: { current: 0, total: 0 },
      errors: [],
      statusLog: [],
      isRunning: false,
      isPaused: false,
    });
    setProcessingTiming({ startTime: null, endTime: null, duration: null });
    // Run-scoped extras that would otherwise survive a reset: the reCAPTCHA
    // skip summary card, per-stage cost accumulation, MS star/dismiss
    // selections, and a stale synthesis error banner.
    clearSkippedDueToRecaptcha();
    clearRefusals();
    resetCostTracking();
    msClear();
    setSynthesisError(null);
    // The next debounced save writes the empty results. The key also holds
    // the settings, so it is never removed.
    startNewSession();
  }, [
    handleStop,
    resetResults,
    setFilterResults,
    setProcessing,
    setProcessingTiming,
    clearSkippedDueToRecaptcha,
    clearRefusals,
    resetCostTracking,
    msClear,
    setSynthesisError,
    startNewSession,
  ]);

  // --- Export handlers ---
  const exportResults = useCallback(() => {
    const { results: liveResults, processingTiming: liveTiming } = useAnalyzerStore.getState();
    exportAnalysisReport({ results: liveResults, processingTiming: liveTiming, config });
  }, [config]);

  // The run that the Pipeline page shows, for feedback given there. Rebuilt only
  // when another run's results land, so that the handlers keep their identity.
  const { runId, runDate, fromDryRun, fromTestPapers } = results;
  const runStamp = useMemo(
    () => resultsStamp({ runId, runDate, fromDryRun, fromTestPapers }),
    [runId, runDate, fromDryRun, fromTestPapers]
  );

  // --- Filter verdict cycling ---
  // Each click is also recorded as a filter-override feedback event right
  // away (latest-wins per paper; moving a paper back to the filter's verdict
  // removes it). Overrides used to be diffed out of the buckets only when
  // scoring started, so every click made after a run was silently dropped.
  const recordFilterOverride = feedback.recordFilterOverride;
  const setFilterVerdict = useCallback(
    (paperId, currentVerdict, nextVerdict) => {
      if (currentVerdict === nextVerdict) return;
      const BUCKET_BY_VERDICT = { YES: 'yes', MAYBE: 'maybe', NO: 'no' };
      const { filterResults: liveFilterResults } = useAnalyzerStore.getState();
      const livePaper = liveFilterResults[BUCKET_BY_VERDICT[currentVerdict]]?.find(
        (p) => p.id === paperId
      );
      if (livePaper) {
        recordFilterOverride({
          arxivId: livePaper.arxivId ?? livePaper.id,
          paperTitle: livePaper.title,
          summary: livePaper.filterSummary ?? '',
          justification: livePaper.filterJustification ?? '',
          originalVerdict: livePaper.originalVerdict,
          newVerdict: nextVerdict,
          ...runStamp,
        });
      }
      setFilterResults((prev) => {
        const currentBucket = BUCKET_BY_VERDICT[currentVerdict];
        const nextBucket = BUCKET_BY_VERDICT[nextVerdict];
        if (!currentBucket || !nextBucket) return prev;
        const paper = prev[currentBucket].find((p) => p.id === paperId);
        if (!paper) return prev;
        const updatedPaper = { ...paper, filterVerdict: nextVerdict };
        return {
          ...prev,
          [currentBucket]: prev[currentBucket].filter((p) => p.id !== paperId),
          [nextBucket]: [...prev[nextBucket], updatedPaper],
        };
      });
    },
    [setFilterResults, recordFilterOverride, runStamp]
  );

  // --- Notes on the run that the Pipeline page shows ---
  const { addScopedFeedback } = feedback;
  const notesOnRun = useMemo(
    () => scopedNotesOn(feedback.events, runStamp),
    [feedback.events, runStamp]
  );
  const bucketFeedbackByBucket = useMemo(
    () =>
      Object.fromEntries(
        notesOnRun.filter((e) => e.scope?.kind === 'bucket').map((e) => [e.scope.bucket, e.text])
      ),
    [notesOnRun]
  );
  const handleBucketFeedback = useCallback(
    ({ bucket, text }) =>
      addScopedFeedback({ scope: { kind: 'bucket', bucket }, text, ...runStamp }),
    [addScopedFeedback, runStamp]
  );
  const scoreReviewFeedbackSavedText =
    notesOnRun.find((e) => e.scope?.kind === 'score-review')?.text ?? '';
  const handleScoreReviewFeedback = useCallback(
    (text) => addScopedFeedback({ scope: { kind: 'score-review' }, text, ...runStamp }),
    [addScopedFeedback, runStamp]
  );

  // --- Run note, written below the briefing of that run ---
  const viewedStamp = useMemo(() => briefingStamp(selectedEntry), [selectedEntry]);
  const runFeedbackSavedText = useMemo(
    () =>
      scopedNotesOn(feedback.events, viewedStamp).find((e) => e.scope?.kind === 'run')?.text ?? '',
    [feedback.events, viewedStamp]
  );
  const handleRunFeedback = useCallback(
    (text) => addScopedFeedback({ scope: { kind: 'run' }, text, ...viewedStamp }),
    [addScopedFeedback, viewedStamp]
  );

  // --- Filter row paper comment ---
  // Resolve the real title/summary from the filter buckets so the feedback
  // event doesn't carry an empty paperTitle (which renders a blank main line
  // in FeedbackItem). Row comment callbacks key papers by arxivId ?? id.
  const handleFilterRowComment = useCallback(
    ({ arxivId, text }) => {
      // Read the live buckets from the store at call time (rather than
      // closing over the subscribed `filterResults`) so this handler stays
      // referentially stable across filter-batch updates — a prerequisite
      // for the memoized FilterResultRow to skip re-renders.
      const liveFilterResults = useAnalyzerStore.getState().filterResults;
      const paper = [
        ...(liveFilterResults.yes ?? []),
        ...(liveFilterResults.maybe ?? []),
        ...(liveFilterResults.no ?? []),
      ].find((p) => (p.arxivId ?? p.id) === arxivId);
      feedback.addPaperComment(
        {
          arxivId,
          paperTitle: paper?.title ?? '',
          quickSummary: paper?.filterSummary ?? '',
          score: null,
          ...runStamp,
        },
        text
      );
    },
    [feedback, runStamp]
  );

  // --- MS gate per-row paper comment ---
  // Same title resolution as handleMSStar/handleMSDismiss: the score-review
  // surface renders from results.availablePapers.
  const handleMSRowComment = useCallback(
    ({ arxivId, text }) => {
      // getState() read keeps this handler stable across results updates
      // (see handleFilterRowComment).
      const liveResults = useAnalyzerStore.getState().results;
      const paper = (liveResults.availablePapers ?? []).find(
        (p) => (p.arxivId ?? p.id) === arxivId
      );
      feedback.addPaperComment(
        {
          arxivId,
          paperTitle: paper?.title ?? '',
          quickSummary: paper?.filterSummary ?? '',
          score: paper?.relevanceScore ?? null,
          ...runStamp,
        },
        text
      );
    },
    [feedback, runStamp]
  );

  // --- Gate resume handler (shared) ---
  // Resume the pipeline after the user clicks Continue at any review gate
  // (filter review, score review, pre-briefing review) — all three gates
  // pause via pauseRef + isPaused, so one stable callback serves them all.
  const resumePipeline = useCallback(() => {
    pauseRef.current = false;
    setProcessing((prev) => ({ ...prev, isPaused: false }));
  }, [setProcessing]);

  // Note: id resolution priority differs by purpose:
  // - lookup uses (p.id ?? p.arxivId) === id to match the row's data-testid key
  // - event payload uses arxivId: paper.arxivId ?? paper.id (arxivId is the
  //   canonical identifier in downstream feedback events)
  // Both paths reduce to the same value in practice because arXiv papers
  // always have arxivId; the asymmetry exists only to handle pre-feature
  // edge cases where a paper might carry only `id`.

  // useCallback deps include `feedback` (the whole hook return object) rather
  // than specific methods like feedback.addStar. The hook return object is
  // memoized inside useFeedback (useMemo), so its identity only changes when
  // the underlying events change — listing it is equivalent to listing
  // individual methods and matches the existing pattern in the codebase.

  // Star or dismiss a paper at the score-review gate: toggles it in the MS
  // store, which decides the PDF selection, and records the same reaction as
  // feedback. ensureStar and ensureDismiss leave a matching earlier event
  // alone, and undoing the click takes back only an event of this run.
  const handleMSReaction = useCallback(
    (type, id) => {
      const { msStarredIds, msDismissedIds, results: liveResults } = useAnalyzerStore.getState();
      const isUndo = (type === 'star' ? msStarredIds : msDismissedIds).has(id);
      if (type === 'star') msAddStar(id);
      else msAddDismiss(id);
      const paper = (liveResults.availablePapers ?? []).find((p) => (p.id ?? p.arxivId) === id);
      if (!paper) return;
      const reaction = {
        arxivId: paper.arxivId ?? paper.id,
        paperTitle: paper.title,
        quickSummary: paper.filterSummary ?? '',
        score: paper.relevanceScore,
        ...runStamp,
      };
      if (isUndo) feedback.withdrawReaction(type, reaction);
      else if (type === 'star') feedback.ensureStar(reaction);
      else feedback.ensureDismiss(reaction);
    },
    [msAddStar, msAddDismiss, feedback, runStamp]
  );
  const handleMSStar = useCallback((id) => handleMSReaction('star', id), [handleMSReaction]);
  const handleMSDismiss = useCallback((id) => handleMSReaction('dismiss', id), [handleMSReaction]);

  // --- Pre-briefing paper promotion ---
  // ★-ing a cut paper in the expander promotes it into finalRanking so the
  // briefing synthesizer picks it up when the gate is released.
  const handlePromotePaper = useCallback(
    (paper) => {
      setResults((prev) => {
        const alreadyIn = (prev.finalRanking ?? []).some(
          (top) => (top.id ?? top.arxivId) === (paper.id ?? paper.arxivId)
        );
        if (alreadyIn) return prev;
        const merged = [...(prev.finalRanking ?? []), paper].sort(
          (a, b) =>
            (b.finalScore ?? b.relevanceScore ?? 0) - (a.finalScore ?? a.relevanceScore ?? 0)
        );
        return { ...prev, finalRanking: merged };
      });
      // Also record a feedback star so the promotion is visible in the timeline.
      // The paper may already have one.
      feedback.ensureStar({
        arxivId: paper.arxivId ?? paper.id,
        paperTitle: paper.title,
        quickSummary: paper.deepAnalysis?.summary ?? paper.scoreJustification ?? '',
        score: paper.finalScore ?? paper.relevanceScore ?? 0,
        ...runStamp,
      });
    },
    [setResults, feedback, runStamp]
  );

  // --- Briefing generation ---
  const handleGenerateBriefing = useCallback(async () => {
    // Live store reads (not the subscribed slices) keep this callback stable
    // across run-time updates so the memoized MainArea isn't invalidated.
    const {
      results: liveResults,
      filterResults: liveFilterResults,
      reactContext: liveContext,
      processing: { stage: stageBefore },
      briefingUI: { synthesisError: lastFailure },
    } = useAnalyzerStore.getState();

    // Mock results must never reach the paid models. The results say where
    // they came from (lib/analyzer/runInfo.js), also after a reload.
    const fromDryRun = !!liveResults?.fromDryRun;

    const generationMetadata = buildGenerationMetadata({
      config,
      profile,
      filterResults: liveFilterResults,
      papersScreened: liveResults?.allPapers?.length ?? 0,
      coverage: liveResults?.coverage,
      testMode: fromDryRun,
      minimalTest: !!liveResults?.fromTestPapers,
    });

    // Writing counts as a run: Stop reaches it through the shared controller,
    // and nothing else can start and replace that controller. Safe to overwrite
    // the ref: the Generate button is disabled while the pipeline is running.
    const controller = new AbortController();
    abortControllerRef.current = controller;
    stageBeforeWritingRef.current = stageBefore;
    setProcessing((prev) => ({
      ...prev,
      isRunning: true,
      stage: 'synthesizing',
      progress: { current: 0, total: 0 },
      // This attempt replaces the one that failed.
      errors: prev.errors.filter((e) => !lastFailure || !e.endsWith(lastFailure)),
    }));

    try {
      await runBriefingGeneration({
        results: liveResults,
        briefingModel: generationMetadata.briefingModel,
        pdfModel: config?.pdfModel,
        quickSummaryModel: config?.quickSummaryModel,
        quickSummaryConcurrency: config?.quickSummaryConcurrency,
        maxRetries: config?.maxRetries,
        briefingRetryOnYes: config.briefingRetryOnYes ?? true,
        briefingRetryOnMaybe: config.briefingRetryOnMaybe ?? false,
        editorQuestionsEnabled: config.editorQuestions ?? true,
        profile,
        password,
        // Engagement (stars/dismisses/comments) and the pipeline archive must
        // reach the synthesizer exactly as they do on the auto-run path.
        feedbackEvents: liveContext?.feedback?.events ?? [],
        filterResults: liveFilterResults,
        saveBriefing: stableSaveBriefingAndSwitch,
        generationMetadata,
        setSynthesizing,
        setSynthesisError,
        setBriefingCheckResult,
        setBriefingStage,
        addStatus,
        addError,
        onRefusal: (entry) => useAnalyzerStore.getState().addRefusal(entry),
        // Per-stage token-usage accumulation, same sink the pipeline uses.
        onUsage: useAnalyzerStore.getState().addStageUsage,
        abortSignal: controller.signal,
        // The dry run's own tester is gone after a reload. Nothing can pause a
        // manual generation, so a new one has nothing to wait for.
        mockTester: fromDryRun
          ? (mockAPITesterRef.current ??= new MockAPITester({
              abortControllerRef,
              pauseRef,
              waitForResume: async () => {},
            }))
          : null,
      });
    } catch (err) {
      if (!isAbortError(err)) throw err;
    } finally {
      // After Stop, handleStop has reset the state, and a new run may own it.
      if (!controller.signal.aborted) {
        stageBeforeWritingRef.current = null;
        setProcessing((prev) => ({ ...prev, isRunning: false, stage: stageBefore }));
      }
    }
    // Store setters (setSynthesizing etc.) are stable getState() actions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, profile, password, stableSaveBriefingAndSwitch]);

  // Proposals that wait for a decision open at the review step. They come from
  // the round after a briefing or from a request in this dialog that the
  // reader closed without deciding.
  const openSuggestDialog = useCallback(() => setShowSuggestDialog(true), []);

  // --- Derived data (useMemo) ---
  const abstractOnlyPapers = useMemo(() => {
    const deepAnalyzedIds = new Set(results.finalRanking.map((p) => p.id));
    return results.scoredPapers.filter((p) => !deepAnalyzedIds.has(p.id));
  }, [results.finalRanking, results.scoredPapers]);

  const { scoredPapers, failedPapers } = results;
  const filterSortedPapers = useMemo(() => {
    const scoredPaperIds = new Set(judgedPapers({ scoredPapers, failedPapers }).map((p) => p.id));
    return {
      scoredPaperIds,
      scoredYesCount: filterResults.yes.filter((p) => scoredPaperIds.has(p.id)).length,
      scoredMaybeCount: filterResults.maybe.filter((p) => scoredPaperIds.has(p.id)).length,
    };
  }, [scoredPapers, failedPapers, filterResults.yes, filterResults.maybe]);

  const feedbackIndex = useMemo(
    () => buildReactionIndex(feedback.events, runStamp.testMode),
    [feedback.events, runStamp]
  );

  // Shared "feedback since the last profile update" list — consumed by both
  // MainArea (profile view) and SuggestDialog, so the filter runs once.
  const newFeedback = useMemo(
    () => feedback.getNewSince(profile?.lastFeedbackCutoff ?? 0),
    [feedback, profile?.lastFeedbackCutoff]
  );

  // Refreshed after commit, like saveBriefingAndSwitchRef.
  useEffect(() => {
    proposalInputsRef.current = {
      pendingFeedback: newFeedback,
      autoProposals,
      profile,
      profileName: activeProfileName,
      config,
      briefingHistory,
      loadBriefing,
      password,
    };
  });

  // MainArea's subtree only reads processing.{stage,isRunning,isPaused}
  // (ProgressTimeline subscribes to the store directly for progress/logs).
  // Passing a memoized subset keeps the memoized MainArea from re-rendering
  // on every statusLog/progress tick.
  const processingForMainArea = useMemo(
    () => ({
      stage: processing.stage,
      isRunning: processing.isRunning,
      isPaused: processing.isPaused,
    }),
    [processing.stage, processing.isRunning, processing.isPaused]
  );

  // useCallback: renderPaperCard is handed down through the memoized MainArea
  // to the results list; card props themselves are stable references
  // (feedback hook is memoized), so the memo'd RankedPaperCard skips re-renders.
  const renderPaperCard = useCallback(
    (paper, idx, showDeepAnalysis) => {
      const entry = feedbackIndex.get(paper.id);
      return (
        <RankedPaperCard
          key={paper.id}
          paper={paper}
          idx={idx}
          showDeepAnalysis={showDeepAnalysis}
          starred={entry?.starred ?? false}
          dismissed={entry?.dismissed ?? false}
          run={runStamp}
          feedbackEvents={feedback.events}
          onStar={feedback.addStar}
          onDismiss={feedback.addDismiss}
          onComment={feedback.addPaperComment}
        />
      );
    },
    [feedbackIndex, runStamp, feedback]
  );

  // --- Stable wrappers for handlers previously declared inline in JSX ---
  const handleRemoveOrphanBriefing = useCallback(
    (id) => {
      forgetBriefing(id);
      setActiveView('welcome');
    },
    [forgetBriefing]
  );

  // A deleted briefing that is open gives way to the next one in the list.
  const handleDeleteBriefing = useCallback(
    (id) => {
      deleteBriefing(id);
      if (id !== viewedBriefingId) return;
      const listed = briefingHistory.filter((b) => b.id === id || !b.archived);
      const at = listed.findIndex((b) => b.id === id);
      const next = listed[at + 1] ?? listed[at - 1];
      setActiveView(next ? `briefing:${next.id}` : 'welcome');
    },
    [deleteBriefing, viewedBriefingId, briefingHistory]
  );

  // --- Feedback on the briefing in view ---
  const handleBriefingAddComment = useCallback(
    (arxivId, text) => {
      const paper = selectedEntry?.briefing?.papers?.find((p) => p.arxivId === arxivId);
      if (!paper) return;
      feedback.addPaperComment(
        {
          arxivId,
          paperTitle: paper.title,
          // Synthesized papers have no quickSummary; use the card's pitch +
          // why-it-matters so Suggest sees more than a bare title.
          quickSummary: briefingPaperSummary(paper),
          score: paper.score,
          ...viewedStamp,
        },
        text
      );
    },
    [selectedEntry, viewedStamp, feedback]
  );
  const briefingReactions = useMemo(
    () => ({
      star: (paper) => feedback.addStar({ ...paper, ...viewedStamp }),
      dismiss: (paper) => feedback.addDismiss({ ...paper, ...viewedStamp }),
      answer: (answer) => feedback.recordAnswer({ ...answer, ...viewedStamp }),
    }),
    [feedback, viewedStamp]
  );

  // Written below a briefing (`briefingId`), or at Gate 3, whose
  // `options.origin` 'pre-briefing' has briefingClient forward the note to the
  // briefing writer.
  const handleAddGeneralComment = useCallback(
    (text, briefingId, options) => {
      const { briefingDate, ...run } = briefingId ? viewedStamp : runStamp;
      feedback.addGeneralComment(text, briefingDate, briefingId, { ...options, ...run });
    },
    [feedback, viewedStamp, runStamp]
  );

  // --- Auth gate ---
  if (!isAuthenticated) {
    return (
      <main
        style={{
          minHeight: '100vh',
          background: 'var(--aparture-bg)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 'var(--aparture-space-6)',
        }}
      >
        <div
          style={{
            background: 'var(--aparture-surface)',
            border: '1px solid var(--aparture-hairline)',
            borderRadius: '4px',
            padding: 'var(--aparture-space-8)',
            maxWidth: '400px',
            width: '100%',
          }}
        >
          <div style={{ textAlign: 'center', marginBottom: 'var(--aparture-space-6)' }}>
            <Lock
              className="w-12 h-12"
              style={{
                margin: '0 auto var(--aparture-space-4)',
                display: 'block',
                color: 'var(--aparture-accent)',
              }}
            />
            {/* Wordmark — same serif Ap[ar]ture treatment as the sidebar logo. */}
            <h1
              style={{
                fontFamily: 'var(--aparture-font-serif)',
                fontSize: 'var(--aparture-text-2xl)',
                fontWeight: 700,
                letterSpacing: '-0.01em',
                color: 'var(--aparture-ink)',
                marginBottom: '8px',
              }}
            >
              <span>Ap</span>
              <span
                style={{
                  color: 'var(--aparture-accent)',
                  fontWeight: 700,
                  borderBottom: '3px solid var(--aparture-accent)',
                  paddingBottom: '2px',
                }}
              >
                ar
              </span>
              <span>ture</span>
            </h1>
            <p
              style={{
                fontFamily: 'var(--aparture-font-sans)',
                fontSize: 'var(--aparture-text-sm)',
                color: 'var(--aparture-mute)',
              }}
            >
              Enter the <code>ACCESS_PASSWORD</code> from your <code>.env.local</code> file.
            </p>
          </div>

          <form
            onSubmit={handleAuth}
            style={{ display: 'flex', flexDirection: 'column', gap: 'var(--aparture-space-4)' }}
          >
            <div>
              <input
                type="password"
                aria-label="Password"
                autoComplete="current-password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                style={{
                  width: '100%',
                  padding: '12px 16px',
                  background: 'var(--aparture-bg)',
                  border: '1px solid var(--aparture-hairline)',
                  borderRadius: '4px',
                  fontFamily: 'var(--aparture-font-sans)',
                  fontSize: 'var(--aparture-text-sm)',
                  color: 'var(--aparture-ink)',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <button
              type="submit"
              disabled={authing}
              style={{
                width: '100%',
                padding: '12px 16px',
                background: 'var(--aparture-accent)',
                color: '#fff',
                border: '1px solid var(--aparture-accent)',
                borderRadius: '4px',
                fontFamily: 'var(--aparture-font-sans)',
                fontSize: 'var(--aparture-text-sm)',
                fontWeight: 500,
                cursor: authing ? 'not-allowed' : 'pointer',
                opacity: authing ? 0.6 : 1,
                transition: 'all 150ms ease',
              }}
            >
              {authing ? 'Checking…' : 'Unlock'}
            </button>

            <p
              style={{
                fontFamily: 'var(--aparture-font-sans)',
                fontSize: 'var(--aparture-text-xs)',
                color: 'var(--aparture-mute)',
                textAlign: 'center',
                margin: 0,
              }}
            >
              First time here?{' '}
              <a
                href="https://joshspeagle.github.io/aparture/getting-started/install"
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--aparture-mute)', textDecoration: 'underline' }}
              >
                Install guide ↗
              </a>
            </p>
          </form>

          {authError && (
            <div
              role="alert"
              style={{
                marginTop: 'var(--aparture-space-4)',
                padding: 'var(--aparture-space-3)',
                background: 'rgba(239,68,68,0.08)',
                border: '1px solid rgba(239,68,68,0.3)',
                borderRadius: '4px',
              }}
            >
              <p
                style={{
                  fontFamily: 'var(--aparture-font-sans)',
                  fontSize: 'var(--aparture-text-sm)',
                  color: 'var(--aparture-danger-text)',
                }}
              >
                {authError}
              </p>
            </div>
          )}
        </div>
      </main>
    );
  }

  // --- Authenticated shell ---
  return (
    <div className="shell">
      {/* Mobile-only top bar (hamburger + wordmark) — display: none ≥768px. */}
      <MobileTopBar onMenuClick={openMobileSidebar} />

      <Sidebar
        briefingHistory={briefingHistory}
        feedbackEvents={feedback.events}
        activeView={activeView}
        onSelectView={handleSelectView}
        onNewBriefing={handleNewBriefing}
        newBriefingDisabled={processing?.isRunning ?? false}
        feedbackCount={feedback.events.length}
        onDeleteBriefing={handleDeleteBriefing}
        onToggleArchive={toggleArchive}
        mobileOpen={mobileSidebarOpen}
      />

      {/* Scrim behind the open drawer — tap to close (mobile only). */}
      {mobileSidebarOpen && (
        <div className="shell-scrim" onClick={closeMobileSidebar} aria-hidden="true" />
      )}

      <main className="shell-main">
        <div className="shell-notices" aria-live="polite">
          {unsavedBriefings.length > 0 && (
            <ShellNotice
              tone="danger"
              actionLabel={retryingUnsaved ? 'Saving…' : 'Try again'}
              onAction={retryUnsaved}
              disabled={retryingUnsaved}
            >
              {unsavedBriefings.length === 1
                ? `The briefing of ${unsavedBriefings[0].date} is not saved to disk.`
                : `${unsavedBriefings.length} briefings are not saved to disk.`}{' '}
              {briefingSaveError && `The last attempt failed with "${briefingSaveError}". `}
              This browser holds the only copy, so keep its site data.
            </ShellNotice>
          )}
          {pipelineNeeds && (
            <ShellNotice
              tone={isGateWaiting ? 'info' : 'danger'}
              actionLabel="Open Pipeline"
              onAction={() => setActiveView('pipeline')}
            >
              {pipelineNeeds}
            </ShellNotice>
          )}
          {readyBriefingId !== null && briefingHistory.some((b) => b.id === readyBriefingId) && (
            <ShellNotice
              actionLabel="Open briefing"
              onAction={() => setActiveView(`briefing:${readyBriefingId}`)}
            >
              Your new briefing is ready.
            </ShellNotice>
          )}
        </div>
        <MainArea
          activeView={activeView}
          onNavigate={setActiveView}
          // Briefing views
          selectedEntry={selectedEntry}
          selectedStatus={selectedStatus}
          selectedError={selectedError}
          onRetryLoadBriefing={retryLoadBriefing}
          onRemoveOrphanBriefing={handleRemoveOrphanBriefing}
          currentBriefing={currentBriefing}
          results={results}
          feedbackEvents={feedback.events}
          onStar={briefingReactions.star}
          onDismiss={briefingReactions.dismiss}
          onAddComment={handleBriefingAddComment}
          onAnswer={briefingReactions.answer}
          // Profile view
          profile={profile}
          updateProfile={updateProfile}
          updateNotes={updateNotes}
          pendingProposals={autoProposals.pending}
          revertToRevision={handleRevertToRevision}
          clearHistory={clearHistory}
          migrationNotice={migrationNotice}
          dismissMigrationNotice={dismissMigrationNotice}
          draftContent={draftContent}
          setDraftContent={setDraftContent}
          newFeedback={newFeedback}
          onSuggestClick={openSuggestDialog}
          disabled={processing?.isRunning ?? false}
          // Named profiles
          profiles={profiles}
          activeProfileName={activeProfileName}
          onSaveProfileAs={saveAs}
          onSwitchProfile={switchTo}
          onDeleteProfile={handleDeleteProfile}
          onRenameProfile={handleRenameProfile}
          // Settings view
          config={config}
          setConfig={setConfig}
          processing={processingForMainArea}
          // Pipeline view
          testState={testState}
          processingTiming={processingTiming}
          filterResults={filterResults}
          filterSortedPapers={filterSortedPapers}
          abstractOnlyPapers={abstractOnlyPapers}
          renderPaperCard={renderPaperCard}
          catchUp={catchUp}
          onStart={handleStart}
          onPause={handlePause}
          onResume={handleResume}
          onStop={handleStop}
          onReset={handleReset}
          onRunDryRun={runDryRunTest}
          onRunMinimalTest={runMinimalTest}
          onExport={exportResults}
          onSetVerdict={setFilterVerdict}
          bucketFeedbackByBucket={bucketFeedbackByBucket}
          onBucketFeedback={handleBucketFeedback}
          scoreReviewFeedbackSavedText={scoreReviewFeedbackSavedText}
          onScoreReviewFeedback={handleScoreReviewFeedback}
          onAddPaperComment={handleFilterRowComment}
          onSkipRemainingGates={skipRemainingGates}
          onContinueAfterFilter={resumePipeline}
          onContinueAfterScoreReview={resumePipeline}
          onAddMSPaperComment={handleMSRowComment}
          onContinueAfterReview={resumePipeline}
          msStarredIds={msStarredIds}
          msDismissedIds={msDismissedIds}
          onMSStar={handleMSStar}
          onMSDismiss={handleMSDismiss}
          // Briefing card (generate button)
          synthesizing={synthesizing}
          synthesisError={synthesisError}
          briefingCheckResult={briefingCheckResult}
          briefingStage={briefingStage}
          onGenerateBriefing={handleGenerateBriefing}
          // Feedback panel
          feedbackCutoff={profile?.lastFeedbackCutoff ?? 0}
          lastFeedbackCutoff={profile?.lastFeedbackCutoff ?? null}
          runFeedbackSavedText={runFeedbackSavedText}
          onRunFeedback={handleRunFeedback}
          onAddGeneralComment={handleAddGeneralComment}
          onPromotePaper={handlePromotePaper}
          // NotebookLM
          podcastDuration={podcastDuration}
          setPodcastDuration={setPodcastDuration}
          notebookLMModel={notebookLMModel}
          setNotebookLMModel={setNotebookLMModel}
          notebookLMGenerating={notebookLMGenerating}
          notebookLMStatus={notebookLMStatus}
          notebookLMContent={notebookLMContent}
          onGenerateNotebookLM={generateNotebookLM}
          // Logout
          onLogout={handleLogout}
        />
      </main>

      {/* SuggestDialog — modal, always mounted at root */}
      <SuggestDialog
        isOpen={showSuggestDialog}
        onClose={() => setShowSuggestDialog(false)}
        profile={profile?.content ?? ''}
        notes={profile?.notes ?? []}
        newFeedback={newFeedback}
        briefingHistory={briefingHistory}
        loadBriefing={loadBriefing}
        briefingModel={config.briefingModel ?? config.pdfModel ?? DEFAULT_MODEL_ID}
        provider={(
          MODEL_REGISTRY[config.briefingModel ?? config.pdfModel]?.provider ?? 'Google'
        ).toLowerCase()}
        password={password}
        rejectedSuggestions={profile?.rejectedSuggestions ?? []}
        preset={autoProposals.pending}
        onProposals={(proposals) =>
          autoProposals.recordRound({ pending: { ...proposals, profileName: activeProfileName } })
        }
        onAccept={(outcome) => {
          // Profile side: content + revision for accepted changes. Feedback
          // side: only the events behind accepted changes become
          // incorporated, stamped with the same appliedAt as the revision.
          recordSuggestionOutcome(outcome);
          feedback.markIncorporated(outcome.incorporatedEventIds, outcome.appliedAt);
          // A "no change" answer decides nothing about earlier proposals.
          if (outcome.kind !== 'no-change') autoProposals.clearPending();
          setShowSuggestDialog(false);
        }}
      />
    </div>
  );
}
