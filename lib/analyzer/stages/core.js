// Shared per-pipeline closure helpers: token-usage recording, pause/resume
// waiting, and the robust (retry + correction) API-call wrappers. Created
// once per createAnalysisPipeline call so abort/pause semantics stay
// single-instance, then passed to every stage factory via the deps object.
// Extracted from lib/analyzer/pipeline.js as part of the stages/ split.
//
// Abort: every helper takes the RUN's AbortSignal explicitly (startProcessing
// captures it once per run and threads it through the stages). The
// abortControllerRef fallback exists only for callers outside a run (the
// dry-run MockAPITester); re-reading the ref mid-run is exactly what let a
// stopped run pick up the next run's live signal and keep billing.

import { CacheWarmupGate, callWithRetries, getLLMBarrier } from '../rateLimit.js';
import { RateLimitError, isNonRetryableError } from '../RateLimitError.js';
import { isContentRefusal } from '../ContentRefusalError.js';
import { abortError, abortableDelay, isAbortError, throwIfAborted } from '../../abort.js';
import { providerKeyForModel } from './support.js';

export function createPipelineCore({ store, abortControllerRef, pauseRef }) {
  // Resolve the signal a helper call is bound to: the run's own signal when
  // the caller passes one (always, from the stages), else whatever the ref
  // holds right now (out-of-run callers only).
  const resolveSignal = (signal) => signal ?? abortControllerRef.current?.signal;

  // Per-pipeline, reset at run start. Only the refusal-fallback leg uses it —
  // see the CacheWarmupGate docblock for why the pool's own cacheWarmup
  // doesn't cover that path.
  const warmupGate = new CacheWarmupGate();
  // Record one route response's token usage against a pipeline stage.
  // Routes sum tokensIn/tokensOut/cacheReadTok across their internal provider
  // calls and return them on the 200 body; mock (dry-run) responses carry no
  // usage fields, so dry runs accumulate nothing and the cost UI stays hidden.
  const recordUsage = (stage, model, data) => {
    if (typeof data?.tokensIn !== 'number' && typeof data?.tokensOut !== 'number') return;
    store().addStageUsage(stage, model, {
      tokensIn: data.tokensIn ?? 0,
      tokensOut: data.tokensOut ?? 0,
      cacheReadTok: data.cacheReadTok ?? 0,
    });
  };

  // Resolves when the user resumes (pauseRef cleared), rejects with the abort
  // shape when `signal` (the run's) fires — immediately via the abort event,
  // not on the next 100 ms poll.
  const waitForResume = (signal) => {
    const runSignal = resolveSignal(signal);
    return new Promise((resolve, reject) => {
      const listens = typeof runSignal?.addEventListener === 'function';
      const finish = (err) => {
        clearInterval(checkPause);
        if (listens) runSignal.removeEventListener('abort', onAbort);
        if (err) reject(err);
        else resolve();
      };
      const onAbort = () => finish(abortError());
      const checkPause = setInterval(() => {
        if (runSignal?.aborted) {
          finish(abortError());
          return;
        }
        if (!pauseRef.current) finish();
      }, 100);
      if (runSignal?.aborted) {
        finish(abortError());
        return;
      }
      if (listens) runSignal.addEventListener('abort', onAbort, { once: true });
    });
  };

  // `options.signal` is the run's AbortSignal, captured ONCE here and used for
  // every check, sleep, barrier and gate below — see the module note.
  // `options.model` is the stage's slot model, whose provider the retries wait
  // on, and `options.pool` the worker pool it runs in. Whether and when to retry
  // is callWithRetries' decision (rateLimit.js).
  const makeRobustAPICall = async (
    apiCallFunction,
    parseFunction,
    context = '',
    originalPromptInfo = '',
    { signal, model, pool } = {}
  ) => {
    const runSignal = resolveSignal(signal);
    const { addStatus } = store();
    const { config } = store().reactContext;
    // Set once, when config.refusalPolicy is 'fallback' and the primary model
    // has already been refused. Threaded into apiCallFunction as a third
    // argument so the retry re-issues against config.refusalFallbackModel;
    // stages that don't support the override simply ignore it.
    let modelOverride = null;

    // One call, plus the frontend corrections of a reply that does not parse.
    const attempt = async () => {
      if (pauseRef.current) await waitForResume(runSignal);

      // A fallback attempt may be the first call this run to a provider the
      // stage's worker pool never warmed (its cacheWarmup is derived from
      // the slot model). Gate it so N concurrent fallbacks don't each pay a
      // cache-create. Non-warming providers pass straight through, and the
      // normal path is untouched.
      const send = () => apiCallFunction(undefined, false, modelOverride);
      let responseText = modelOverride
        ? await warmupGate.run(providerKeyForModel(modelOverride), send, runSignal)
        : await send();
      throwIfAborted(runSignal);

      let lastError;
      try {
        return parseFunction(responseText);
      } catch (parseError) {
        lastError = parseError;
        addStatus(`${context} - Initial parse failed: ${parseError.message}`);
      }

      for (let correctionCount = 1; correctionCount <= config.maxCorrections; correctionCount++) {
        try {
          throwIfAborted(runSignal);
          if (pauseRef.current) await waitForResume(runSignal);

          addStatus(
            `${context} - Frontend correction attempt ${correctionCount}/${config.maxCorrections} (backend already attempted validation)`
          );

          const correctionPrompt = `The response still has issues after backend validation. Please provide a properly formatted response.

  Previous response:
  ${responseText}

  Error: ${lastError.message}

  ${originalPromptInfo ? `Original task: ${originalPromptInfo}` : ''}

  Your entire response MUST ONLY be a single, valid JSON object/array. DO NOT respond with anything other than valid JSON.`;

          responseText = await apiCallFunction(correctionPrompt, true, modelOverride);
          throwIfAborted(runSignal);

          const result = parseFunction(responseText);
          addStatus(`${context} - Correction ${correctionCount} succeeded`);
          return result;
        } catch (correctionError) {
          // Not parse failures: a stop, a refusal, a rate limit or a
          // deterministic failure in the correction leg gets the same
          // treatment as on the main call instead of another correction.
          if (
            isAbortError(correctionError) ||
            runSignal?.aborted ||
            correctionError instanceof RateLimitError ||
            isNonRetryableError(correctionError)
          ) {
            throw correctionError;
          }
          lastError = correctionError;
          addStatus(
            `${context} - Correction ${correctionCount} failed: ${correctionError.message}`
          );
        }
      }
      throw new Error(`All corrections failed. Last error: ${lastError.message}`);
    };

    // Content refusal: a safety classifier declined. Deterministic — the same
    // prompt to the same classifier returns the same refusal, and every
    // attempt bills input tokens. Under 'fallback' the call is re-issued once
    // against the fallback model; otherwise, or when that is refused too, the
    // stage applies the skip-vs-fail half of config.refusalPolicy.
    const attemptWithFallback = async () => {
      try {
        return await attempt();
      } catch (error) {
        if (modelOverride) error.fromFallbackModel = true;
        if (!isContentRefusal(error)) throw error;
        const fallbackModel = config.refusalFallbackModel;
        if (config.refusalPolicy === 'fallback' && fallbackModel && !modelOverride) {
          modelOverride = fallbackModel;
          addStatus(
            `${context} - ${error.provider ?? 'provider'} declined (${error.category ?? 'unknown'}); retrying on fallback model ${fallbackModel}`
          );
          // The worker pool waited on the *slot* model's provider before
          // calling us. The fallback model may belong to another one.
          await getLLMBarrier(providerKeyForModel(fallbackModel)).acquire(runSignal);
          throwIfAborted(runSignal);
          return attemptWithFallback();
        }
        // The flag rides on the error because stage catches otherwise swallow
        // failures to keep the run alive — they check it to know when to
        // re-throw.
        error.refusalFatal = config.refusalPolicy === 'fail';
        throw error;
      }
    };

    return callWithRetries(attemptWithFallback, {
      provider: () => providerKeyForModel(modelOverride ?? model),
      maxRetries: config.maxRetries,
      signal: runSignal,
      pool,
      onRetry: (error, retry) =>
        addStatus(
          `${context} - API call failed, retrying ${retry}/${config.maxRetries}: ${error.message}`
        ),
    });
  };

  const makeMockRobustAPICall = async (
    mockApiFunction,
    parseFunction,
    context = '',
    { signal } = {}
  ) => {
    const runSignal = resolveSignal(signal);
    const { addStatus } = store();
    const { config } = store().reactContext;
    let lastError = null;

    for (let retryCount = 0; retryCount <= config.maxRetries; retryCount++) {
      try {
        // Check for abort before each retry
        throwIfAborted(runSignal);
        if (pauseRef.current) {
          await waitForResume(runSignal);
        }

        let responseText = await mockApiFunction();
        // The MockAPITester polls the shared ref, which a newer run may
        // already own — re-check this run's own signal after every call.
        throwIfAborted(runSignal);

        try {
          const result = parseFunction(responseText);
          return result;
        } catch (parseError) {
          lastError = parseError;
          addStatus(`${context} - Mock parse failed: ${parseError.message}`);
        }

        for (let correctionCount = 1; correctionCount <= config.maxCorrections; correctionCount++) {
          try {
            // Check for abort before each correction
            throwIfAborted(runSignal);
            if (pauseRef.current) {
              await waitForResume(runSignal);
            }

            addStatus(`${context} - Mock correction ${correctionCount}/${config.maxCorrections}`);
            responseText = await mockApiFunction(true); // Pass isCorrection = true
            throwIfAborted(runSignal);
            const result = parseFunction(responseText);
            addStatus(`${context} - Mock correction ${correctionCount} succeeded`);
            return result;
          } catch (correctionError) {
            if (isAbortError(correctionError) || runSignal?.aborted) {
              throw abortError();
            }
            lastError = correctionError;
            addStatus(
              `${context} - Mock correction ${correctionCount} failed: ${correctionError.message}`
            );
          }
        }

        if (retryCount < config.maxRetries) {
          addStatus(
            `${context} - Mock corrections failed, retry ${retryCount + 1}/${config.maxRetries}`
          );
        } else {
          throw new Error(
            `Mock retries exhausted. Last error: ${lastError?.message || 'Unknown error'}`
          );
        }
      } catch (apiError) {
        if (isAbortError(apiError) || runSignal?.aborted) {
          throw abortError();
        }
        // Playwright-unavailable is an infrastructure gap that won't fix
        // itself on retry; propagate immediately for the caller to aggregate.
        if (apiError?.code === 'PLAYWRIGHT_UNAVAILABLE_RECAPTCHA') {
          throw apiError;
        }
        lastError = apiError;
        if (retryCount < config.maxRetries) {
          addStatus(
            `${context} - Mock API failed, retrying ${retryCount + 1}/${config.maxRetries}: ${apiError.message}`
          );

          // Sleep with abort checking
          await abortableDelay(500, runSignal);
        } else {
          throw apiError;
        }
      }
    }

    throw lastError;
  };

  const resetWarmupGate = () => warmupGate.reset();

  return {
    recordUsage,
    waitForResume,
    makeRobustAPICall,
    makeMockRobustAPICall,
    resetWarmupGate,
  };
}
