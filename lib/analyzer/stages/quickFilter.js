// Stage 2: quick LLM filter (YES/MAYBE/NO triage).
// Extracted from lib/analyzer/pipeline.js as part of the stages/ split.
// Reads all state from store()/store().reactContext at call time.

import { MockAPITester } from '../mockApi.js';
import { AnalysisWorkerPool, getLLMBarrier } from '../rateLimit.js';
import { RateLimitError, parseRouteError } from '../RateLimitError.js';
import { isContentRefusal, RefusalHaltError } from '../ContentRefusalError.js';
import { abortError, isAbortError, throwIfAborted } from '../../abort.js';
import { extractJsonFromLlmOutput } from '../../../utils/json.js';
import {
  coverageWithout,
  failureReason,
  providerKeyForModel,
  warnIfFreeTierLikelyToThrottle,
} from './support.js';
import { profileWithNotes } from '../../profile/editorialNotes.js';

export function createPerformQuickFilter(deps) {
  const {
    store,
    abortControllerRef,
    pauseRef,
    mockAPITesterRef,
    waitForResume,
    recordUsage,
    makeRobustAPICall,
    makeMockRobustAPICall,
  } = deps;

  // `signal` is the run's AbortSignal (startProcessing threads it in). It is
  // captured once here — never re-read from abortControllerRef mid-stage.
  const performQuickFilter = async (papers, isDryRun = false, { signal } = {}) => {
    const runSignal = signal ?? abortControllerRef.current?.signal;
    const { addError, password, setFilterResults, setProcessing, setResults } = store();
    const { config, profile } = store().reactContext;
    if (!config.useQuickFilter) {
      return papers; // Skip filtering if disabled
    }

    setProcessing((prev) => ({
      ...prev,
      stage: 'Filtering',
      progress: { current: 0, total: papers.length },
    }));

    const batchSize = config.filterBatchSize || 10;
    const totalBatches = Math.ceil(papers.length / batchSize);

    // Initialize filter results
    setFilterResults({
      total: papers.length,
      yes: [],
      maybe: [],
      no: [],
      inProgress: true,
      currentBatch: 0,
      totalBatches,
    });

    const filteredPapers = [];
    const allVerdicts = [];

    // Build batches up front so the worker pool can dispatch them in parallel.
    const batches = [];
    for (let i = 0; i < papers.length; i += batchSize) {
      batches.push(papers.slice(i, Math.min(i + batchSize, papers.length)));
    }

    // Stage 2 parallelism. Dry-run stays single-threaded for deterministic
    // pacing in the UI; live runs fan out. Clamped 1–20.
    const concurrency = isDryRun ? 1 : Math.max(1, Math.min(20, config.filterConcurrency ?? 3));

    // Anthropic prompt-cache warmup: the first worker's first call runs solo
    // so siblings read the cache instead of racing parallel creates. Google
    // and OpenAI skip this (OpenAI auto-caches, Google doesn't cache).
    const providerLower = providerKeyForModel(config.filterModel);
    const shouldWarmupCache = !isDryRun && providerLower === 'anthropic';

    // Pre-flight warning when free-tier Gemini Flash-Lite × concurrency is
    // likely to trigger 429 cascades. Cheap UX win.
    if (!isDryRun) {
      warnIfFreeTierLikelyToThrottle({
        provider: providerLower,
        model: config.filterModel,
        concurrency,
        totalBatches,
        addStatus: store().addStatus,
        stageLabel: 'Stage 2 filter',
      });
    }

    const filterPool = new AnalysisWorkerPool({
      concurrency,
      cacheWarmup: shouldWarmupCache,
      abortSignal: runSignal,
      // Per-provider rate-limit barrier: when one batch hits 429, all
      // siblings pause for the Retry-After window. Live runs only — dry-run
      // doesn't hit a real provider.
      barrierFor: !isDryRun ? () => getLLMBarrier(providerLower) : null,
    });

    let completedBatches = 0;
    let papersProcessed = 0;
    let rateLimitedBatches = 0;
    let failedBatches = 0;
    const answered = new Set(); // papers with a verdict from the model

    await filterPool.run(batches, async (batch, batchIndex) => {
      throwIfAborted(runSignal);
      if (pauseRef.current) {
        await waitForResume(runSignal);
      }

      try {
        let verdicts;

        if (isDryRun) {
          // Mock filter for dry run using the mock API tester
          const mockApiCall = async (isCorrection = false) => {
            if (!mockAPITesterRef.current) {
              mockAPITesterRef.current = new MockAPITester({
                abortControllerRef,
                pauseRef,
                waitForResume,
              });
            }
            return await mockAPITesterRef.current.mockQuickFilter(batch, isCorrection);
          };

          const parseResponse = (text) => {
            const cleaned = extractJsonFromLlmOutput(text);
            const parsed = JSON.parse(cleaned);
            // Ensure we return an array format
            return Array.isArray(parsed) ? parsed : parsed.verdicts || [];
          };

          verdicts = await makeMockRobustAPICall(
            mockApiCall,
            parseResponse,
            `Mock filter batch ${batchIndex + 1}/${totalBatches}`,
            { signal: runSignal }
          );
        } else {
          // Real API call
          // modelOverride is supplied by makeRobustAPICall only when the
          // refusal 'fallback' policy re-issues a declined call; null on
          // every normal call, so the configured slot model is used.
          const makeAPICall = async (
            correctionPrompt = null,
            isCorrection = false,
            modelOverride = null
          ) => {
            const effectiveModel = modelOverride ?? config.filterModel;
            const requestBody = {
              papers: batch.map((p) => ({ title: p.title, id: p.id, abstract: p.abstract })),
              scoringCriteria: profileWithNotes(profile.content, profile.notes, 'selection'),
              password: password,
              model: effectiveModel,
            };

            if (isCorrection && correctionPrompt) {
              requestBody.correctionPrompt = correctionPrompt;
            }

            const response = await fetch('/api/quick-filter', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(requestBody),
              signal: runSignal,
            });

            if (!response.ok) {
              // 429/503 -> RateLimitError (with retryAfterMs from the route).
              // Other non-OK -> Error with the route's actual `details`
              // string ("google: invalid argument") instead of a generic blob.
              await parseRouteError(response, providerKeyForModel(effectiveModel));
            }

            const data = await response.json();
            if (data.error) {
              throw new Error(data.error);
            }

            recordUsage('filter', effectiveModel, data);

            // Prefer the server-validated verdicts over raw model text —
            // same contract as the score/rescore/analyze-pdf stages. With
            // thinking-enabled models, rawResponse can carry a prose
            // preamble that fails the JSON parse and triggers a billed
            // frontend correction call despite valid verdicts in hand.
            if (Array.isArray(data.verdicts)) {
              return JSON.stringify(data.verdicts);
            }
            return data.rawResponse;
          };

          const parseResponse = (text) => {
            const cleaned = extractJsonFromLlmOutput(text);
            const parsed = JSON.parse(cleaned);
            if (!parsed.verdicts && Array.isArray(parsed)) {
              return { verdicts: parsed };
            }
            return parsed;
          };

          const result = await makeRobustAPICall(
            makeAPICall,
            parseResponse,
            `Filter batch ${batchIndex + 1}/${totalBatches}`,
            '',
            { signal: runSignal, model: config.filterModel, pool: filterPool }
          );

          verdicts = result.verdicts || result;
        }

        // Apply verdicts to papers
        // Handle both array format (real API) and paperIndex format (mock API)
        const verdictsArray = Array.isArray(verdicts) ? verdicts : [];

        // Accumulate bucket additions locally and commit ONE store update per
        // batch. The old per-paper setFilterResults cloned the growing bucket
        // arrays O(n²) across a run AND triggered a React render per paper.
        const bucketAdds = { yes: [], maybe: [], no: [] };

        verdictsArray.forEach((verdict) => {
          // Get the paper based on paperIndex (1-indexed) or by order
          const paperIdx = verdict.paperIndex
            ? verdict.paperIndex - 1
            : verdictsArray.indexOf(verdict);

          if (paperIdx >= 0 && paperIdx < batch.length) {
            const paper = batch[paperIdx];
            answered.add(paper);
            paper.filterVerdict = verdict.verdict;
            // Phase 1.5.1: capture the original verdict + the model's summary
            // and justification so the UI can show them and track user overrides.
            paper.originalVerdict = verdict.verdict;
            paper.filterSummary = verdict.summary ?? '';
            paper.filterJustification = verdict.justification ?? '';

            if (verdict.verdict === 'YES') {
              bucketAdds.yes.push(paper);
            } else if (verdict.verdict === 'MAYBE') {
              bucketAdds.maybe.push(paper);
            } else {
              bucketAdds.no.push(paper);
            }

            // Add to filtered list if in selected categories
            if (config.categoriesToScore.includes(verdict.verdict)) {
              filteredPapers.push(paper);
            }
          }
        });

        if (bucketAdds.yes.length || bucketAdds.maybe.length || bucketAdds.no.length) {
          setFilterResults((prev) => ({
            ...prev,
            yes: bucketAdds.yes.length ? [...prev.yes, ...bucketAdds.yes] : prev.yes,
            maybe: bucketAdds.maybe.length ? [...prev.maybe, ...bucketAdds.maybe] : prev.maybe,
            no: bucketAdds.no.length ? [...prev.no, ...bucketAdds.no] : prev.no,
          }));
        }

        allVerdicts.push(...verdictsArray);
        filterPool.noteSuccess();
      } catch (error) {
        // A stopped run must not degrade this batch into MAYBE (a store
        // write on the run's behalf) — re-throw so the pool halts.
        if (isAbortError(error) || runSignal?.aborted) {
          throw abortError();
        }
        // Safety-classifier refusal: record it so the run summary can
        // explain the gap, then fall through to this stage's existing
        // degrade-and-continue path. Under refusalPolicy 'fail',
        // makeRobustAPICall marks the error refusalFatal and we halt the
        // run instead (RefusalHaltError is the pool's fatal signal).
        if (isContentRefusal(error)) {
          const scope = `batch ${batchIndex + 1} (${batch.length} papers)`;
          store().addRefusal({
            stage: 'filter',
            scope,
            provider: error.provider,
            model: error.model,
            category: error.category,
            raw: error.raw,
          });
          if (error.refusalFatal)
            throw new RefusalHaltError({ refusal: error, stage: 'filter', scope });
        }
        // The provider refuses further work: the stage reports it once, below.
        if (filterPool.noteFailure(error)) return;
        if (error instanceof RateLimitError) rateLimitedBatches += 1;
        failedBatches += 1;
        addError(`Filter batch ${batchIndex + 1} failed: ${failureReason(error)}`);
      }

      completedBatches += 1;
      papersProcessed += batch.length;
      setFilterResults((prev) => ({ ...prev, currentBatch: completedBatches }));
      setProcessing((prev) => ({
        ...prev,
        progress: { current: papersProcessed, total: papers.length },
      }));
    });
    // The pool returns early (without throwing) when the signal fires between
    // tasks; a stopped run must not go on to summarize or hand back papers.
    throwIfAborted(runSignal);

    const unanswered = papers.filter((paper) => !answered.has(paper));
    if (filterPool.stoppedBy) {
      // Papers without a verdict stay out of the buckets, and so out of this
      // run and out of the seen-papers index. Passing them on instead would
      // send an unscreened day to scoring.
      setResults((prev) => ({ ...prev, coverage: coverageWithout(unanswered, prev.coverage) }));
      addError(
        `Filtering stopped after ${answered.size} of ${papers.length} papers. ` +
          `The other ${unanswered.length} were not screened and return on your next run. ` +
          `Cause: ${failureReason(filterPool.stoppedBy)}`
      );
    } else if (unanswered.length > 0) {
      // The filter gave no verdict on these, so scoring decides, whichever
      // verdicts the reader scores.
      // They go into the MAYBE bucket because the filter-review gate rebuilds
      // papersToScore from the buckets, and the summary counts allVerdicts.
      for (const paper of unanswered) {
        paper.filterVerdict = 'MAYBE';
        paper.originalVerdict = 'MAYBE';
        paper.filterFailed = true;
        allVerdicts.push({ verdict: 'MAYBE', title: paper.title });
      }
      filteredPapers.push(...unanswered);
      setFilterResults((prev) => ({ ...prev, maybe: [...prev.maybe, ...unanswered] }));
    }

    setFilterResults((prev) => ({ ...prev, inProgress: false }));

    // Compute final counts from allVerdicts (the local accumulator) rather
    // than reading store().filterResults, which may lag behind during the loop.
    const yesCount = allVerdicts.filter((v) => v.verdict === 'YES').length;
    const maybeCount = allVerdicts.filter((v) => v.verdict === 'MAYBE').length;
    const noCount = allVerdicts.filter((v) => v.verdict === 'NO').length;
    console.log(`\n=== FILTER SUMMARY ===`);
    console.log(`Total papers: ${papers.length}`);
    console.log(`YES: ${yesCount} (${Math.round((yesCount / papers.length) * 100)}%)`);
    console.log(`MAYBE: ${maybeCount} (${Math.round((maybeCount / papers.length) * 100)}%)`);
    console.log(`NO: ${noCount} (${Math.round((noCount / papers.length) * 100)}%)`);
    console.log(`Papers proceeding to scoring: ${filteredPapers.length}`);

    // End-of-stage summary in the activity log. Surfaces rate-limit count
    // separately so users can distinguish "free-tier RPM cap" from harder
    // failures (validation, auth, etc.).
    const rlSuffix = rateLimitedBatches > 0 ? `, ${rateLimitedBatches} rate-limited` : '';
    store().addStatus(
      `Filter complete: ${completedBatches - failedBatches}/${totalBatches} batches succeeded${rlSuffix}`
    );

    return filteredPapers;
  };

  return performQuickFilter;
}
