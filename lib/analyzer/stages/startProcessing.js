// Pipeline orchestrator: runs Stage 1 fetch through briefing generation,
// including the three review gates (filter-review, score-review,
// pre-briefing-review). Extracted from lib/analyzer/pipeline.js as part of
// the stages/ split. Reads all state from store()/store().reactContext at
// call time; the stage functions arrive pre-bound via the deps object so
// they share the same refs and core helpers.

import { announcedOn, formatCoverage } from '../../arxiv/coverage.js';
import { TEST_PAPERS } from '../../../utils/testUtils.js';
import { isAbortError, throwIfAborted } from '../../abort.js';
import { buildGenerationMetadata } from '../generationMetadata.js';
import { judgedPapers, unjudgedIds } from '../judgedPapers.js';
import { resolveAdditiveSet } from '../resolveAdditiveSet.js';
import { newRunInfo } from '../runInfo.js';

// What a startProcessing call reports back to its caller (the dry-run /
// minimal-test wrappers branch on it):
//   'ignored'    — the reentry guard refused to start (a run was in flight)
//   'aborted'    — stopped by the user; this run was still the latest one
//   'superseded' — stopped AND a newer run has since started; the caller
//                  must not touch shared state on this run's behalf
//   'finished'   — wrote a briefing
//   'failed'     — ended without a briefing; the run's errors say why
export const RUN_OUTCOME = Object.freeze({
  IGNORED: 'ignored',
  ABORTED: 'aborted',
  SUPERSEDED: 'superseded',
  FINISHED: 'finished',
  FAILED: 'failed',
});

export function createStartProcessing(deps) {
  const {
    store,
    abortControllerRef,
    pauseRef,
    mockAPITesterRef,
    skipRemainingGatesRef,
    waitForResume,
    recordUsage,
    resetWarmupGate,
    fetchPapers,
    performQuickFilter,
    scoreAbstracts,
    postProcessScores,
    analyzePDFs,
  } = deps;

  // Run identity. Every startProcessing call gets its own id and its own
  // AbortController; `activeRun` names the run that currently owns the
  // store. Stop aborts the run's controller and frees the UI at once
  // (handleStop flips isRunning), so the user can Start again while the
  // stopped run is still unwinding. The stopped run then (a) sees ITS OWN
  // aborted signal at every checkpoint — the signal is captured here and
  // threaded through every stage, never re-read from abortControllerRef —
  // and (b) skips its end-of-run state writes once it is no longer current.
  let runSeq = 0;
  let activeRun = null;

  const startProcessing = async (
    isDryRun = false,
    useTestPapers = false,
    { latestOnly = false } = {}
  ) => {
    const {
      addError,
      clearSkippedDueToRecaptcha,
      clearRefusals,
      processing,
      resetFilterResults,
      resetResults,
      setFilterResults,
      setProcessing,
      setProcessingTiming,
      setResults,
    } = store();
    // Reentry guard: a second concurrent startProcessing would share
    // filterResults state with the first, so every paper would get pushed
    // to the buckets twice (with independent LLM responses). Zustand updates
    // are synchronous, so checking + flipping `isRunning` in the same JS
    // microtask is safe against same-turn double-fires.
    if (processing?.isRunning) {
      console.warn('[pipeline] startProcessing ignored — a run is already in progress');
      return RUN_OUTCOME.IGNORED;
    }

    const run = { id: ++runSeq, controller: new AbortController() };
    const { signal } = run.controller;
    activeRun = run;
    const isCurrentRun = () => activeRun === run;
    // Errors are reported only for a live, current run: once Stop fires,
    // anything that surfaces is a consequence of the abort, not a failure.
    const reportError = (message) => {
      if (isCurrentRun() && !signal.aborted) addError(message);
    };
    let wroteBriefing = false;
    // Evaluated at each exit (early returns included — a `return` inside the
    // try below skips the code after its finally).
    const outcome = () => {
      if (!signal.aborted) return wroteBriefing ? RUN_OUTCOME.FINISHED : RUN_OUTCOME.FAILED;
      return isCurrentRun() ? RUN_OUTCOME.ABORTED : RUN_OUTCOME.SUPERSEDED;
    };

    // A run that finds nothing relevant saves no briefing, so its covered date and
    // papers are recorded here. Without it, the next run would pay to screen them
    // again. Papers that no model judged have held the date back already
    // (coverageWithout). The newest announcement stays unseen and is requested
    // again, so the reader can adjust the criteria and screen it once more. Its date
    // is `latest`, because `through` also counts days with metadata edits alone.
    // Returns the recorded date.
    const recordJudgedPapers = () => {
      const { filterResults, results, reactContext } = store();
      const { latest, through } = results.coverage ?? {};
      if (isDryRun || useTestPapers || signal.aborted || !through) return null;
      const covered = latest && latest < through ? latest : through;
      const { yes, maybe, no } = filterResults;
      const judged = new Set([...yes, ...maybe, ...no, ...judgedPapers(results)].map((p) => p.id));
      for (const id of unjudgedIds(filterResults, results)) judged.delete(id);
      const earlier = results.allPapers.filter(
        (p) => announcedOn(p) < (latest ?? through) && judged.has(p.id)
      );
      reactContext.recordCovered?.(covered, earlier);
      return covered;
    };
    const reportNothingRelevant = (message) => {
      const covered = recordJudgedPapers();
      reportError(
        covered ? `${message} Your next run continues from ${formatCoverage(covered)}.` : message
      );
    };

    const { config } = store().reactContext;
    const startTime = new Date();
    const runInfo = newRunInfo({ isDryRun, useTestPapers });
    // For the downloaded report. Settings can change after the run; they are
    // locked while it goes on.
    const { selectedCategories, useQuickFilter, filterModel, scoringModel, pdfModel } = config;
    const runSettings = {
      selectedCategories,
      useQuickFilter,
      filterModel,
      scoringModel,
      pdfModel,
    };
    setProcessingTiming({ startTime, endTime: null, duration: null });
    setProcessing((prev) => ({
      ...prev,
      isRunning: true,
      isPaused: false,
      errors: [],
      statusLog: [],
    }));

    // Reset Playwright-skip aggregation on every new run so the end-of-run
    // summary card reflects only the current run.
    clearSkippedDueToRecaptcha();
    clearRefusals();
    // The cache-warmup gate's primed entry has a ~5 min TTL, so a new run must
    // warm again rather than inherit an open gate from the previous one.
    resetWarmupGate?.();

    // Reset per-stage token-usage accumulation so the end-of-run cost line
    // reflects only the current run.
    store().resetCostTracking();

    // NOTE: resetResults() / resetFilterResults() deliberately do NOT run
    // here. Wiping results at run-start would destroy the previous run's data
    // (hot tier included, via the debounced save) even when this run is
    // stopped or dies during Stage 1 fetch. The reset instead happens at the
    // first success point where new-run data lands: fetchPapers (just before
    // its allPapers write) and the useTestPapers branch below. Cheap UI state
    // (cost tracking, reCAPTCHA skips, MS selections) still clears at
    // run-start above/below.

    pauseRef.current = false;
    skipRemainingGatesRef.current = false;
    // Published for handleStop only. The pipeline itself never reads the ref
    // back during the run — it uses `signal` (this run's), captured above.
    abortControllerRef.current = run.controller;

    // Clear MS star/dismiss selections from any prior run.
    store().msClear();

    let finalPapers = []; // Track final papers locally

    try {
      let papers;

      if (useTestPapers) {
        // Use hardcoded test papers for minimal test
        setProcessing((prev) => ({ ...prev, stage: 'fetching' }));
        papers = TEST_PAPERS;
        // First success point where new-run data lands: full slice
        // replacement drops the previous run's results and its run-added
        // keys (availablePapers, failedPapers, allAnalyzedPapers) — see the
        // run-start note above for why this doesn't happen earlier.
        resetResults();
        resetFilterResults();
        setResults((prev) => ({ ...prev, allPapers: papers }));
      } else {
        // Stage 1: Fetch papers from arXiv
        // A dry run checks the setup, so one announcement is enough.
        papers = await fetchPapers({ signal, latestOnly: latestOnly || isDryRun });
        throwIfAborted(signal);
        // fetchPapers has said why, and has left the previous results alone.
        if (papers.length === 0) return outcome();
      }
      // Lands with the papers, so that feedback on the results that were on
      // screen until now belongs to their own run.
      setResults((prev) => ({ ...prev, ...runInfo, runSettings }));

      // Stage 2: Quick filter (if enabled)
      let papersToScore = papers;
      if (config.useQuickFilter) {
        papersToScore = await performQuickFilter(papers, isDryRun, { signal });
        throwIfAborted(signal);

        // Phase B: pauseAfterFilter gate. When enabled, the pipeline halts
        // here so the user can review filter results and apply overrides via
        // the ProgressTimeline's interactive UI. The UI sets pauseRef.current
        // = true when it detects the 'filter-review' stage, and the user
        // clicks "Continue to scoring →" which sets it back to false. The
        // gate also opens when every verdict is NO, so that the reader can
        // rescue a paper. Without any verdict there is nothing to review.
        const { yes, maybe, no } = store().filterResults;
        const verdictCount = yes.length + maybe.length + no.length;
        if (config.pauseAfterFilter && !skipRemainingGatesRef.current && verdictCount > 0) {
          setProcessing((prev) => ({ ...prev, stage: 'filter-review' }));
          pauseRef.current = true;
          await waitForResume(signal);
          // Re-read the buckets (user overrides during the pause) AND the
          // fresh config, then rebuild papersToScore by conditionally
          // including each bucket based on membership in categoriesToScore —
          // exactly mirroring the pre-gate path. Hardcoding YES-always /
          // NO-never here would silently drop NO-selected papers and ignore
          // a MAYBE-only selection.
          const freshStore = store();
          const categoriesToScore = freshStore.reactContext.config?.categoriesToScore ?? [
            'YES',
            'MAYBE',
          ];
          papersToScore = [
            ...(categoriesToScore.includes('YES') ? freshStore.filterResults.yes : []),
            // A paper whose filter call failed is scored in any case.
            ...freshStore.filterResults.maybe.filter(
              (p) => p.filterFailed || categoriesToScore.includes('MAYBE')
            ),
            ...(categoriesToScore.includes('NO') ? freshStore.filterResults.no : []),
          ];
        }

        if (papersToScore.length === 0) {
          if (verdictCount === papers.length) {
            reportNothingRelevant(
              'No papers passed the initial filter. Consider adjusting filter criteria or categories.'
            );
          } else {
            // The stage has already said that it stopped early.
            recordJudgedPapers();
          }
          return outcome();
        }

        console.log(`\n=== FILTER COMPLETE ===`);
        console.log(
          `Papers proceeding to scoring: ${papersToScore.length} of ${papers.length} (${Math.round((papersToScore.length / papers.length) * 100)}%)`
        );
      }

      // Stage 3: Score abstracts (now returns only successfully scored papers)
      const scoredPapers = await scoreAbstracts(papersToScore, isDryRun, { signal });
      throwIfAborted(signal);

      if (scoredPapers.length === 0) {
        // One score of 0 shows that scoring works. The scoring stage has
        // already named the papers that got no score.
        if (judgedPapers(store().results).length === 0) {
          reportError(
            'No papers could be scored successfully. Check your API configuration and try again.'
          );
        } else {
          reportNothingRelevant('No papers scored above 0 for your profile.');
        }
        return outcome();
      }

      // Stage 3.5: Post-process scores for consistency (optional)
      let postProcessedPapers = scoredPapers;
      if (config.enableScorePostProcessing) {
        postProcessedPapers = await postProcessScores(scoredPapers, isDryRun, { signal });
        throwIfAborted(signal);
      }

      // Stage 4: Select top papers for deep analysis (now working with filtered, sorted, and optionally post-processed papers)
      setProcessing((prev) => ({ ...prev, stage: 'selecting' }));

      // Hoist eligibility filter before the gate — UI candidate list is availablePapers (no failed-to-score papers visible).
      // availablePapers is already score-sorted: scoreAbstracts returns a sorted array (see pipeline.js ~line 954)
      // and postProcessScores re-sorts its output (see pipeline.js ~line 1202). Filter preserves that order.
      // resolveAdditiveSet's top-N slice therefore operates on score-ranked input without an extra sort here.
      const availablePapers = postProcessedPapers.filter((paper) => paper.relevanceScore > 0);

      if (availablePapers.length === 0) {
        reportNothingRelevant(
          'No papers qualified for deep analysis, because rescoring lowered every score to 0.'
        );
        return outcome();
      }

      // Expose availablePapers to the score-review UI BEFORE the gate
      setResults((prev) => ({ ...prev, scoredPapers: postProcessedPapers, availablePapers }));

      // MS gate: pause for user to review which papers go to PDF analysis
      const latestConfig = store().reactContext.config;
      if (latestConfig.pauseBeforeDeepAnalysis && !skipRemainingGatesRef.current) {
        store().addStatus(`Score review: ${availablePapers.length} papers awaiting selection`);
        setProcessing((prev) => ({ ...prev, stage: 'score-review' }));
        pauseRef.current = true;
        await waitForResume(signal);
      }

      // Resolve the additive PDF set after the gate. maxDeepAnalysis comes
      // from the fresh store config (not the run-start closure snapshot) so
      // a settings change made during the gate pause takes effect.
      const freshStore = store();
      const topPapers = resolveAdditiveSet({
        availablePapers,
        maxDeepAnalysis: freshStore.reactContext.config?.maxDeepAnalysis ?? config.maxDeepAnalysis,
        starredIds: freshStore.msStarredIds,
        dismissedIds: freshStore.msDismissedIds,
      });

      if (topPapers.length === 0) {
        reportError(
          'You dismissed every paper at the score review, so there was nothing to read. Keep at least one paper on your next run.'
        );
        return outcome();
      }

      console.log(`\n=== SELECTION SUMMARY ===`);
      console.log(`Available papers for deep analysis: ${availablePapers.length}`);
      console.log(`Selected for deep analysis: ${topPapers.length}`);

      store().addStatus(
        `Score review complete: ${topPapers.length} papers selected for PDF analysis`
      );
      setResults((prev) => ({ ...prev, finalRanking: topPapers }));
      const analyzedPapers = await analyzePDFs(topPapers, isDryRun, { signal });
      throwIfAborted(signal);

      // Stage 6: Final ranking and output
      setProcessing((prev) => ({ ...prev, stage: 'complete' }));

      // Sort by final score (or relevance score as fallback)
      analyzedPapers.sort((a, b) => {
        const scoreA = a.finalScore ?? a.relevanceScore ?? 0;
        const scoreB = b.finalScore ?? b.relevanceScore ?? 0;
        return scoreB - scoreA;
      });

      // Re-read finalOutputCount from the fresh store config (not the
      // run-start closure snapshot) so changes made at the gates apply.
      const msStarredIds = store().msStarredIds;
      const finalOutputCount =
        store().reactContext.config?.finalOutputCount ?? config.finalOutputCount;
      const topByScore = analyzedPapers.slice(0, finalOutputCount);
      const topByScoreIds = new Set(topByScore.map((p) => p.id ?? p.arxivId));
      const guaranteedMSStarred = analyzedPapers.filter((p) => {
        const id = p.id ?? p.arxivId;
        return msStarredIds.has(id) && !topByScoreIds.has(id);
      });
      finalPapers = [...topByScore, ...guaranteedMSStarred];
      finalPapers.sort(
        (a, b) => (b.finalScore ?? b.relevanceScore ?? 0) - (a.finalScore ?? a.relevanceScore ?? 0)
      );

      if (finalPapers.length < analyzedPapers.length) {
        store().addStatus(
          `Final Shortlist keeps ${finalPapers.length} of ${analyzedPapers.length} analyzed papers for the briefing`
        );
      }

      // Expose the full analyzed set so the pre-briefing expander UI (Phase 4)
      // can render cut papers without re-fetching.
      setResults((prev) => ({
        ...prev,
        allAnalyzedPapers: analyzedPapers,
        pdfReadCount: analyzedPapers.filter((p) => p.deepAnalysis).length,
        finalRanking: finalPapers,
      }));

      // Stage 7: Briefing generation (auto-runs at end of pipeline)
      if (finalPapers.length > 0) {
        const { config: latestConfig } = store().reactContext;

        if (latestConfig?.pauseBeforeBriefing && !skipRemainingGatesRef.current) {
          // Pause so user can review results + add feedback before briefing
          setProcessing((prev) => ({ ...prev, stage: 'pre-briefing-review' }));
          pauseRef.current = true;
          await waitForResume(signal);

          // Re-read finalRanking from the store in case the user promoted papers
          // from the "show N more analyzed" expander.
          const briefingGateStore = store();
          finalPapers = briefingGateStore.results.finalRanking ?? finalPapers;
        }

        // Generate the briefing
        setProcessing((prev) => ({
          ...prev,
          stage: 'synthesizing',
          progress: { current: 0, total: 0 },
        }));

        // Read the latest state for briefing generation
        const briefingStore = store();
        const briefingCtx = briefingStore.reactContext;

        // Build generation metadata via the shared builder (same fields the
        // manual Generate Briefing path persists — see generationMetadata.js).
        const generationMetadata = buildGenerationMetadata({
          config: latestConfig,
          profile: briefingCtx.profile,
          filterResults: briefingStore.filterResults,
          papersScreened: briefingStore.results.allPapers?.length ?? 0,
          coverage: briefingStore.results.coverage,
          testMode: isDryRun,
          minimalTest: useTestPapers,
        });
        const resolvedBriefingModel = generationMetadata.briefingModel;

        try {
          const { runBriefingGeneration } = await import('../briefingClient.js');
          wroteBriefing = await runBriefingGeneration({
            results: { ...briefingStore.results, finalRanking: finalPapers },
            briefingModel: resolvedBriefingModel,
            pdfModel: latestConfig?.pdfModel,
            quickSummaryModel: latestConfig?.quickSummaryModel,
            quickSummaryConcurrency: latestConfig?.quickSummaryConcurrency,
            maxRetries: latestConfig?.maxRetries,
            briefingRetryOnYes: latestConfig?.briefingRetryOnYes ?? true,
            briefingRetryOnMaybe: latestConfig?.briefingRetryOnMaybe ?? false,
            editorQuestionsEnabled: latestConfig?.editorQuestions ?? true,
            profile: briefingCtx.profile,
            password: briefingStore.password,
            feedbackEvents: briefingCtx.feedback?.events ?? [],
            filterResults: briefingStore.filterResults,
            saveBriefing: briefingCtx.saveBriefing,
            generationMetadata,
            setSynthesizing: briefingStore.setSynthesizing,
            setSynthesisError: briefingStore.setSynthesisError,
            setBriefingCheckResult: briefingStore.setBriefingCheckResult,
            setBriefingStage: briefingStore.setBriefingStage,
            addStatus: briefingStore.addStatus,
            addError: reportError,
            onRefusal: (entry) => store().addRefusal(entry),
            // Per-stage token-usage accumulation (quick summaries + briefing).
            onUsage: recordUsage,
            // THIS run's signal: briefingClient checks it right before
            // saveBriefing, so a stopped run can never save a (duplicate)
            // briefing after the user has started a new one.
            abortSignal: signal,
            // Dry runs must never hit the real quick-summary / synthesize /
            // check-briefing routes — they'd 401 on a keyless install and
            // bill the user on a configured one.
            mockTester: isDryRun ? mockAPITesterRef.current : null,
          });
        } catch (briefingErr) {
          // Abort is not a briefing failure — let the outer handler (which
          // suppresses 'Operation aborted') deal with it.
          if (isAbortError(briefingErr) || signal.aborted) throw briefingErr;
          reportError(`Briefing generation failed: ${briefingErr.message}`);
        }
      }
    } catch (error) {
      if (error?.code === 'REFUSAL_HALT') {
        // refusalPolicy 'fail': the halt message already says what was
        // declined and how to change the policy; the refusal itself is in
        // the refusals slice for the RefusalSummaryCard.
        reportError(error.message);
      } else if (!isAbortError(error)) {
        reportError(`Processing failed: ${error.message}`);
      }
    } finally {
      // A superseded run (stopped, and a newer run already started) must not
      // touch shared state: these writes would flip the NEW run's isRunning
      // to false (defeating the reentry guard), clear its filter progress,
      // and overwrite its timing.
      if (isCurrentRun()) {
        const endTime = new Date();
        const duration = startTime ? endTime - startTime : 0;
        setProcessingTiming((prev) => ({
          ...prev,
          startTime: prev.startTime || startTime,
          endTime,
          duration,
        }));

        // Defensively clear the filter-progress flag so an abort/stop that
        // interrupts the run can never leave "Processing batch X of Y"
        // rendered after the run has ended. The normal path clears it at the
        // end of performQuickFilter; this covers every other exit.
        setFilterResults((prev) => ({ ...prev, inProgress: false }));

        setProcessing((prev) => ({
          ...prev,
          isRunning: false,
          isPaused: false,
          // Use local finalPapers array instead of results.finalRanking
          stage: finalPapers.length > 0 ? 'complete' : 'idle',
        }));
      }
    }

    return outcome();
  };

  return startProcessing;
}
