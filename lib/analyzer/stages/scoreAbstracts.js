// Stage 3: score abstracts 0-10 against the profile.
// Extracted from lib/analyzer/pipeline.js as part of the stages/ split.
// Reads all state from store()/store().reactContext at call time.
//
// Filter-override feedback is no longer recorded here. This stage used to
// diff the filter buckets against each paper's originalVerdict when scoring
// started, which (a) dropped every override made after the run — no scoring
// pass follows a post-run click — and (b) turned the dry-run mock's invalid
// `verdict: 123` into ~15 fake overrides per Dry Run. Overrides are now
// recorded when the pill is clicked (App.setFilterVerdict →
// useFeedback.recordFilterOverride, which accepts only YES/MAYBE/NO).

import { AnalysisWorkerPool, getLLMBarrier } from '../rateLimit.js';
import { RateLimitError, isNonRetryableError, parseRouteError } from '../RateLimitError.js';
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

// Failures of a paper's own call that the next run would repeat.
const isFinal = (error) =>
  isContentRefusal(error) ||
  error?.code === 'VALIDATION_FAILED' ||
  error?.code === 'OUTPUT_TRUNCATED';

export function createScoreAbstracts(deps) {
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

  // `signal` is the run's AbortSignal, captured once (see quickFilter.js).
  const scoreAbstracts = async (papers, isDryRun = false, { signal } = {}) => {
    const runSignal = signal ?? abortControllerRef.current?.signal;
    const { addError, addStatus, password, setProcessing, setResults } = store();
    const { config, profile } = store().reactContext;

    setProcessing((prev) => ({
      ...prev,
      stage: 'initial-scoring',
      progress: { current: 0, total: papers.length },
    }));

    const scoredPapers = [];
    const failedPapers = []; // Papers without a usable score
    const judged = new Set(); // ids the model scored, zeros included
    const ownFailure = new Map(); // id → error of its own call, or of a batch that timed out
    let lastError = null;
    const batchSize = config.scoringBatchSize || config.batchSize || 3; // Use scoringBatchSize, fallback to old batchSize

    // Build batches up front for the worker pool.
    const batches = [];
    for (let i = 0; i < papers.length; i += batchSize) {
      batches.push(papers.slice(i, Math.min(i + batchSize, papers.length)));
    }

    // Stage 3 parallelism. Dry-run stays single-threaded; live runs fan out.
    const concurrency = isDryRun ? 1 : Math.max(1, Math.min(20, config.scoringConcurrency ?? 3));

    const providerLower = providerKeyForModel(config.scoringModel);
    const shouldWarmupCache = !isDryRun && providerLower === 'anthropic';

    if (!isDryRun) {
      warnIfFreeTierLikelyToThrottle({
        provider: providerLower,
        model: config.scoringModel,
        concurrency,
        totalBatches: batches.length,
        addStatus: store().addStatus,
        stageLabel: 'Stage 3 scoring',
      });
    }

    const poolOptions = {
      concurrency,
      abortSignal: runSignal,
      barrierFor: !isDryRun ? () => getLLMBarrier(providerLower) : null,
    };
    let rateLimitedBatches = 0;

    const scoreBatch = async (pool, batch, label) => {
      throwIfAborted(runSignal);
      if (pauseRef.current) {
        await waitForResume(runSignal);
      }

      try {
        let scores;

        if (isDryRun) {
          // Use mock API for dry run
          const mockApiCall = async (isCorrection = false) => {
            return await mockAPITesterRef.current.mockScoreAbstracts(batch, isCorrection);
          };

          const parseResponse = (responseText) => {
            const cleanedText = extractJsonFromLlmOutput(responseText);
            const scores = JSON.parse(cleanedText);

            if (!Array.isArray(scores)) {
              throw new Error('Response is not an array');
            }

            scores.forEach((score, idx) => {
              if (
                !score.hasOwnProperty('paperIndex') ||
                !score.hasOwnProperty('score') ||
                !score.hasOwnProperty('justification')
              ) {
                throw new Error(`Score object ${idx} missing required fields`);
              }
              if (
                typeof score.paperIndex !== 'number' ||
                typeof score.score !== 'number' ||
                typeof score.justification !== 'string'
              ) {
                throw new Error(`Score object ${idx} has invalid field types`);
              }
              // Validate score range (allow 0-10 inclusive)
              if (score.score < 0 || score.score > 10) {
                throw new Error(
                  `Score object ${idx} score must be between 0.0 and 10.0, got ${score.score}`
                );
              }
              // Round to one decimal place to handle floating point precision issues
              score.score = Math.round(score.score * 10) / 10;
            });

            return scores;
          };

          scores = await makeMockRobustAPICall(
            mockApiCall,
            parseResponse,
            `Mock scoring ${label}`,
            { signal: runSignal }
          );
        } else {
          // Use real API for production
          // modelOverride is supplied by makeRobustAPICall only when the
          // refusal 'fallback' policy re-issues a declined call; null on
          // every normal call, so the configured slot model is used.
          const makeAPICall = async (
            correctionPrompt = null,
            isCorrection = false,
            modelOverride = null
          ) => {
            const effectiveModel = modelOverride ?? config.scoringModel;
            const requestBody = {
              papers: batch,
              scoringCriteria: profileWithNotes(profile.content, profile.notes, 'selection'),
              password: password,
              model: effectiveModel,
            };

            if (isCorrection && correctionPrompt) {
              requestBody.correctionPrompt = correctionPrompt;
            }

            const response = await fetch('/api/score-abstracts', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(requestBody),
              signal: runSignal,
            });

            if (!response.ok) {
              await parseRouteError(response, providerKeyForModel(effectiveModel));
            }

            const data = await response.json();
            recordUsage('scoring', effectiveModel, data);
            // If scores are already parsed, return them directly; otherwise return rawResponse for parsing
            if (data.scores && Array.isArray(data.scores)) {
              return JSON.stringify(data.scores);
            }
            return data.rawResponse;
          };

          const parseResponse = (responseText) => {
            const cleanedText = extractJsonFromLlmOutput(responseText);
            const scores = JSON.parse(cleanedText);

            if (!Array.isArray(scores)) {
              throw new Error('Response is not an array');
            }

            scores.forEach((score, idx) => {
              if (
                !score.hasOwnProperty('paperIndex') ||
                !score.hasOwnProperty('score') ||
                !score.hasOwnProperty('justification')
              ) {
                throw new Error(`Score object ${idx} missing required fields`);
              }
              if (
                typeof score.paperIndex !== 'number' ||
                typeof score.score !== 'number' ||
                typeof score.justification !== 'string'
              ) {
                throw new Error(`Score object ${idx} has invalid field types`);
              }
              // Validate score range - allow decimals
              if (score.score < 0 || score.score > 10) {
                throw new Error(
                  `Score object ${idx} score must be between 0.0 and 10.0, got ${score.score}`
                );
              }
              // Round to one decimal place to handle floating point precision issues
              score.score = Math.round(score.score * 10) / 10;
            });

            return scores;
          };

          scores = await makeRobustAPICall(
            makeAPICall,
            parseResponse,
            `Scoring ${label}`,
            `Score ${batch.length} paper abstracts for relevance using the provided criteria`,
            { signal: runSignal, model: config.scoringModel, pool }
          );
        }

        // Process successful scores
        scores.forEach((scoreData) => {
          const paperIdx = scoreData.paperIndex - 1;
          if (paperIdx >= 0 && paperIdx < batch.length) {
            judged.add(batch[paperIdx].id);
            const scoredPaper = {
              ...batch[paperIdx],
              relevanceScore: scoreData.score,
              scoreJustification: scoreData.justification,
              // Store initial scores for post-processing
              initialScore: scoreData.score,
              initialJustification: scoreData.justification,
            };

            // Only add papers with valid scores (> 0) to the main results
            if (scoreData.score > 0) {
              scoredPapers.push(scoredPaper);
            } else {
              // Track papers with score 0 separately
              failedPapers.push({
                ...scoredPaper,
                failureReason: 'Scored as 0 relevance',
              });
            }
          }
        });
        pool.noteSuccess();
      } catch (error) {
        // Check if this is an abort error (incl. fetch's DOMException shape)
        if (isAbortError(error) || runSignal?.aborted) {
          throw abortError();
        }

        // One refused paper refuses its whole batch. Under 'fail' the run
        // halts here (RefusalHaltError is the pool's fatal signal). Otherwise
        // the papers are asked for singly below, and the refusal is recorded
        // for the run summary once it is known which paper it is about.
        if (isContentRefusal(error) && (error.refusalFatal || batch.length === 1)) {
          const scope = batch.length === 1 ? batch[0].title : `${label} (${batch.length} papers)`;
          store().addRefusal({
            stage: 'scoring',
            scope,
            provider: error.provider,
            model: error.model,
            category: error.category,
            raw: error.raw,
          });
          if (error.refusalFatal) {
            throw new RefusalHaltError({ refusal: error, stage: 'scoring', scope });
          }
        }
        if (batch.length === 1 && isFinal(error)) {
          addError(`"${batch[0].title}" was not scored: ${failureReason(error)}`);
        } else {
          lastError = error;
        }
        // A timeout has cost 20 minutes and a billed call, so its papers are not
        // asked for again in this run.
        if (batch.length === 1 || error.code === 'MODEL_TIMEOUT') {
          for (const paper of batch) ownFailure.set(paper.id, error);
        }
        if (pool.noteFailure(error)) return;
        if (error instanceof RateLimitError) rateLimitedBatches += 1;
      }

      setProcessing((prev) => ({
        ...prev,
        progress: { current: judged.size, total: papers.length },
      }));

      // Update results with current scored papers (sorted by score, only successful ones)
      const currentSorted = [...scoredPapers].sort((a, b) => b.relevanceScore - a.relevanceScore);
      setResults((prev) => ({
        ...prev,
        scoredPapers: currentSorted,
        failedPapers: [...failedPapers],
      }));

      // Dry-run only: small pause for visual pacing. Live runs don't need an
      // inter-batch delay — the pool handles spacing via its concurrency limit.
      if (isDryRun) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    };

    let pool = new AnalysisWorkerPool({ ...poolOptions, cacheWarmup: shouldWarmupCache });
    await pool.run(batches, (batch, i) => scoreBatch(pool, batch, `batch ${i + 1}`));

    // Second pass: every paper that still has no score, on its own. This keeps
    // one malformed row or one refused paper from costing its whole batch, and
    // gives papers lost to a short outage another try once it has passed.
    const singles = papers.filter(
      (p) => !judged.has(p.id) && !isNonRetryableError(ownFailure.get(p.id))
    );
    if (singles.length > 0 && !pool.stoppedBy && !isDryRun) {
      throwIfAborted(runSignal);
      addStatus(`Scoring ${singles.length} papers one at a time, as their batches gave no score`);
      pool = new AnalysisWorkerPool({ ...poolOptions, stopOnOutage: true });
      await pool.run(
        singles.map((p) => [p]),
        (batch) => scoreBatch(pool, batch, `"${batch[0].title}"`)
      );
    }
    // A stopped run's empty result would otherwise read as "No papers could
    // be scored successfully. Check your API configuration" upstream.
    throwIfAborted(runSignal);

    // `notScored` keeps these out of the seen-papers index
    // (lib/seenPapers/papersFromBriefing.js): nobody has judged them yet.
    const zeroCount = failedPapers.length;
    const unscored = papers.filter((p) => !judged.has(p.id));
    const cause = pool.stoppedBy ?? lastError;
    const reason = cause ? failureReason(cause) : 'the model returned no valid score';
    const allFailed = [
      ...failedPapers,
      ...unscored.map((p) => ({
        ...p,
        relevanceScore: 0,
        scoreJustification: 'Failed to score after retries',
        failureReason: ownFailure.has(p.id) ? failureReason(ownFailure.get(p.id)) : reason,
        notScored: true,
      })),
    ];
    // Waiting for a paper that fails in the same way every time would hold the
    // covered date back on every run.
    const returning = unscored.filter((p) => !isFinal(ownFailure.get(p.id)));
    setResults((prev) => ({
      ...prev,
      failedPapers: allFailed,
      coverage: coverageWithout(returning, prev.coverage),
    }));
    if (returning.length > 0) {
      const titles = returning.slice(0, 5).map((p) => `"${p.title}"`);
      if (returning.length > titles.length) titles.push(`${returning.length - titles.length} more`);
      addError(
        (pool.stoppedBy
          ? `Scoring stopped after ${judged.size} of ${papers.length} papers. `
          : '') +
          `Not scored, and returning on your next run: ${titles.join(', ')}. Cause: ${reason}`
      );
    }

    // Log summary of results
    console.log(`\n=== SCORING SUMMARY ===`);
    console.log(`Successfully scored papers: ${scoredPapers.length}`);
    console.log(`Failed papers: ${unscored.length}`);
    const rlSuffix = rateLimitedBatches > 0 ? `, ${rateLimitedBatches} rate-limited` : '';
    addStatus(
      `Scoring complete: ${scoredPapers.length} scored, ${zeroCount} not relevant (0.0), ` +
        `${unscored.length} failed${rlSuffix}`
    );

    const finalSorted = [...scoredPapers].sort((a, b) => b.relevanceScore - a.relevanceScore);
    return finalSorted;
  };

  return scoreAbstracts;
}
