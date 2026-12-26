import { useState } from 'react';
import { isTestResults } from '../lib/analyzer/runInfo.js';
import { useAnalyzerStore } from '../stores/analyzerStore.js';

const NOTHING = { errors: 0, refusals: 0 };
const atMost = (counts, shown) => ({
  errors: Math.min(counts.errors, shown.errors),
  refusals: Math.min(counts.refusals, shown.refusals),
});
const isSame = (a, b) => a.errors === b.errors && a.refusals === b.refusals;

/**
 * The one line that sends a reader on another page to the Pipeline page: a gate
 * that waits, else errors, else declined calls that appeared since the page was
 * last open. A run that stops at a declined call also has an error, so the error
 * speaks for both.
 *
 * @param {boolean} isPipelineOpen
 * @returns {{text: string | null, isGate: boolean, announceAgain: () => void}}
 *   `announceAgain` forgets that the page was open, except for what a reload
 *   brought back.
 */
export function usePipelineNotice(isPipelineOpen) {
  const { stage, errors } = useAnalyzerStore((s) => s.processing);
  const refusals = useAnalyzerStore((s) => s.refusals);
  const restoredLog = useAnalyzerStore((s) => s.restoredLog);
  const isTest = useAnalyzerStore((s) => isTestResults(s.results));

  const shown = { errors: errors.length, refusals: refusals.length };
  const [known, setKnown] = useState({ log: null, restored: NOTHING, seen: NOTHING });
  const isRestore = restoredLog !== known.log;
  // A new run empties the lists, and with them both counts.
  const restored = isRestore ? shown : atMost(known.restored, shown);
  const seen = isRestore || isPipelineOpen ? shown : atMost(known.seen, shown);
  if (isRestore || !isSame(restored, known.restored) || !isSame(seen, known.seen)) {
    setKnown({ log: restoredLog, restored, seen });
  }

  const isGate = stage.endsWith('-review');
  let text = null;
  if (isGate) text = 'The run is waiting for your review.';
  else if (shown.errors > seen.errors) {
    text = `The Pipeline page shows ${shown.errors === 1 ? 'an error' : `${shown.errors} errors`}.`;
  } else if (shown.refusals > seen.refusals) {
    const calls = shown.refusals === 1 ? 'a call' : `${shown.refusals} calls`;
    text = `The Pipeline page shows ${calls}${isTest ? ' of a test run' : ''} declined by a safety classifier.`;
  }
  const announceAgain = () => setKnown((prev) => ({ ...prev, seen: prev.restored }));
  return { text: isPipelineOpen ? null : text, isGate, announceAgain };
}
