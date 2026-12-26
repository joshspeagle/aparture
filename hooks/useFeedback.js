import { useCallback, useMemo } from 'react';
import { safeSetItem } from '../lib/persistence/safeStorage.js';
import {
  isEditableFeedback,
  isFilterVerdict,
  isPendingFeedback,
  isTestFeedback,
} from '../lib/profile/feedbackStatus.js';
import { runKey } from '../lib/analyzer/runInfo.js';
import { makeId } from '../lib/makeId.js';
import { useSharedStorage } from './useSharedStorage.js';

const FEEDBACK_STORE = {
  key: 'aparture-feedback',
  empty: [],
  load: (parsed) => (Array.isArray(parsed?.events) ? parsed.events : null),
  // On quota failure, log and keep the in-memory state for the session.
  save: (events) => {
    if (safeSetItem(FEEDBACK_STORE.key, JSON.stringify({ events }))) return;
    console.warn(
      '[useFeedback] localStorage quota exceeded; feedback events could not be persisted (in-memory state preserved for this session)'
    );
  },
};

// The run an event belongs to. The caller copies `runId`, `briefingDate` and
// `testMode` from the results or the briefing that the reader reacted to
// (lib/analyzer/runInfo.js). Feedback on test results is marked `testMode`,
// which keeps it out of suggestions and real briefings (feedbackStatus.js).
function runFields({ runId, testMode }) {
  return { ...(runId ? { runId } : {}), ...(testMode === true ? { testMode: true } : {}) };
}

// Latest-wins replacement (stars/dismisses, scoped notes, overrides) only
// ever replaces an event from the SAME partition: a test-run action never
// overwrites or deletes a real event, and vice versa.
export function samePartition(event, testMode = false) {
  return Boolean(event?.testMode) === Boolean(testMode);
}

// Build a per-paper { starred, dismissed } map scoped to a single partition
// (real runs vs test runs) so test-mode reactions never bleed into real views.
export function buildReactionIndex(events = [], testMode = false) {
  const idx = new Map();
  if (!Array.isArray(events)) return idx;
  for (const e of events) {
    if (!e?.arxivId || (e.type !== 'star' && e.type !== 'dismiss')) continue;
    if (!samePartition(e, testMode)) continue;
    const entry = idx.get(e.arxivId) ?? { starred: false, dismissed: false };
    if (e.type === 'star') {
      entry.starred = true;
      entry.dismissed = false;
    } else {
      entry.dismissed = true;
      entry.starred = false;
    }
    idx.set(e.arxivId, entry);
  }
  return idx;
}

// The single star/dismiss event literal — both the toggling (addStar/
// addDismiss) and non-toggling (ensureStar/ensureDismiss) paths build their
// replacement event here.
function makeReactionEvent(type, paper) {
  return {
    id: makeId(),
    type,
    arxivId: paper.arxivId,
    paperTitle: paper.paperTitle,
    quickSummary: paper.quickSummary,
    score: paper.score,
    timestamp: Date.now(),
    briefingDate: paper.briefingDate,
    ...runFields(paper),
  };
}

export function useFeedback() {
  const [events, updateEvents] = useSharedStorage(FEEDBACK_STORE);

  const replaceStarOrDismiss = useCallback(
    ({ arxivId, testMode }, buildNext) => {
      updateEvents((prev) => {
        const isReaction = (e) =>
          (e.type === 'star' || e.type === 'dismiss') &&
          e.arxivId === arxivId &&
          samePartition(e, testMode);
        const existing = prev.find(isReaction);
        const next = buildNext(existing);
        // Keep-unchanged shortcircuit: buildNext returning the EXISTING event
        // means "leave the log as-is" — no persist round-trip, no reorder
        // (splice-and-reappend would move the event to the tail).
        if (next && next === existing) return prev;
        const filtered = prev.filter((e) => !isReaction(e));
        return next ? [...filtered, next] : filtered;
      });
    },
    [updateEvents]
  );

  const toggleReaction = useCallback(
    (type, paper) => {
      replaceStarOrDismiss(paper, (existing) =>
        existing?.type === type ? null : makeReactionEvent(type, paper)
      );
    },
    [replaceStarOrDismiss]
  );

  const addStar = useCallback((paper) => toggleReaction('star', paper), [toggleReaction]);
  const addDismiss = useCallback((paper) => toggleReaction('dismiss', paper), [toggleReaction]);

  // Non-toggling variants for the score-review gate handlers. The gate's
  // msStarredIds Set toggles independently of the feedback log, so calling
  // the toggling addStar there could silently REMOVE a pre-existing star
  // event while the gate UI shows the paper as starred. ensure* is a no-op
  // when the latest star/dismiss event for the paper already matches
  // (returning `existing` hits replaceStarOrDismiss's keep-unchanged
  // shortcircuit), and otherwise replaces the opposing reaction
  // (latest-wins, like addStar).
  const ensureReaction = useCallback(
    (type, paper) => {
      replaceStarOrDismiss(paper, (existing) =>
        existing?.type === type ? existing : makeReactionEvent(type, paper)
      );
    },
    [replaceStarOrDismiss]
  );

  const ensureStar = useCallback((paper) => ensureReaction('star', paper), [ensureReaction]);
  const ensureDismiss = useCallback((paper) => ensureReaction('dismiss', paper), [ensureReaction]);

  // Undo at the score-review gate: takes back a star or dismissal that this run
  // recorded. One from an earlier run stays.
  const withdrawReaction = useCallback(
    (type, paper) => {
      replaceStarOrDismiss(paper, (existing) =>
        existing?.type === type && existing.runId && existing.runId === paper.runId
          ? null
          : existing
      );
    },
    [replaceStarOrDismiss]
  );

  const addPaperComment = useCallback(
    (paper, text) => {
      updateEvents((prev) => [
        ...prev,
        {
          id: makeId(),
          type: 'paper-comment',
          arxivId: paper.arxivId,
          paperTitle: paper.paperTitle,
          quickSummary: paper.quickSummary,
          score: paper.score,
          text,
          timestamp: Date.now(),
          briefingDate: paper.briefingDate,
          ...runFields(paper),
        },
      ]);
    },
    [updateEvents]
  );

  // options.origin: where the comment was written. 'pre-briefing' marks the
  // Gate 3 note, which briefingClient also sends to the briefing writer as an
  // editorial instruction for that run. options.runId and options.testMode: see
  // runFields.
  const addGeneralComment = useCallback(
    (text, briefingDate, briefingId, options = {}) => {
      updateEvents((prev) => [
        ...prev,
        {
          id: makeId(),
          type: 'general-comment',
          text,
          timestamp: Date.now(),
          briefingDate,
          ...(briefingId ? { briefingId } : {}),
          ...(typeof options.origin === 'string' ? { origin: options.origin } : {}),
          ...runFields(options),
        },
      ]);
    },
    [updateEvents]
  );

  // Filter-override events record that the user disagreed with a paper's
  // Stage 2 verdict; suggest-profile reads them as a "profile too narrow /
  // too broad for the filter" signal. Recorded when the pill is CLICKED
  // (App.setFilterVerdict) — they used to be diffed out of the buckets when
  // scoring started, which silently dropped every override made after a
  // run. Latest-wins per (paper, run): re-clicking replaces the event,
  // and moving a paper back to the filter's own verdict removes it.
  // Verdicts outside YES/MAYBE/NO are refused outright, so mock or corrupt
  // data (the dry run's old `verdict: 123`) can never become feedback.
  const recordFilterOverride = useCallback(
    (paper) => {
      if (!paper?.arxivId) return;
      if (!isFilterVerdict(paper.originalVerdict) || !isFilterVerdict(paper.newVerdict)) return;
      updateEvents((prev) => {
        const sameKey = (e) =>
          e.type === 'filter-override' &&
          e.arxivId === paper.arxivId &&
          runKey(e) === runKey(paper) &&
          samePartition(e, paper.testMode);
        const existing = prev.filter(sameKey);
        if (paper.originalVerdict === paper.newVerdict) {
          return existing.length === 0 ? prev : prev.filter((e) => !sameKey(e));
        }
        if (
          existing.length === 1 &&
          existing[0].originalVerdict === paper.originalVerdict &&
          existing[0].newVerdict === paper.newVerdict
        ) {
          return prev; // already recorded exactly this override
        }
        const event = {
          id: makeId(),
          type: 'filter-override',
          arxivId: paper.arxivId,
          paperTitle: paper.paperTitle,
          summary: paper.summary ?? '',
          justification: paper.justification ?? '',
          originalVerdict: paper.originalVerdict,
          newVerdict: paper.newVerdict,
          timestamp: Date.now(),
          briefingDate: paper.briefingDate,
          ...runFields(paper),
        };
        // Dropping every same-key event also folds duplicates left by the
        // old append-only logger into the single latest one.
        return [...prev.filter((e) => !sameKey(e)), event];
      });
    },
    [updateEvents]
  );

  // Latest-wins per scope and run.
  const addScopedFeedback = useCallback(
    ({ scope, text, briefingDate, runId, testMode }) => {
      if (!text || !text.trim()) return;
      const run = { runId, briefingDate };
      const replaced = (e) =>
        e.type === 'scoped-feedback' &&
        e.scope.kind === scope.kind &&
        e.scope.bucket === scope.bucket &&
        runKey(e) === runKey(run) &&
        samePartition(e, testMode);
      updateEvents((prev) => [
        ...prev.filter((e) => !replaced(e)),
        {
          id: makeId(),
          type: 'scoped-feedback',
          scope,
          text: text.trim(),
          timestamp: Date.now(),
          briefingDate,
          ...runFields({ runId, testMode }),
        },
      ]);
    },
    [updateEvents]
  );

  // Answer to one of the editor's questions at the end of a briefing.
  // Latest-wins per (briefingDate, questionId); tapping the chosen answer
  // again takes it back. The answer reaches suggest-profile as evidence.
  const recordAnswer = useCallback(
    ({ questionId, question, answer, evidence = [], briefingDate, runId, testMode }) => {
      if (!questionId || !answer) return;
      updateEvents((prev) => {
        // Question ids are only q1/q2, so the text is part of the key: two
        // briefings on one day each ask their own q1.
        const same = (e) =>
          e.type === 'answer' &&
          e.questionId === questionId &&
          e.question === question &&
          e.briefingDate === briefingDate &&
          samePartition(e, testMode);
        const existing = prev.find(same);
        const filtered = prev.filter((e) => !same(e));
        return existing?.answer === answer
          ? filtered
          : [
              ...filtered,
              {
                id: makeId(),
                type: 'answer',
                questionId,
                question,
                answer,
                evidence,
                timestamp: Date.now(),
                briefingDate,
                ...runFields({ runId, testMode }),
              },
            ];
      });
    },
    [updateEvents]
  );

  // Delete one event (Feedback panel). For a star or dismiss this is the same
  // as toggling it off; for a comment or note it is the only way to take back
  // a typo or a mistake, which would otherwise be pre-ticked in every Suggest.
  const removeEvent = useCallback(
    (id) => {
      updateEvents((prev) =>
        prev.some((e) => e.id === id) ? prev.filter((e) => e.id !== id) : prev
      );
    },
    [updateEvents]
  );

  // Edit the text of a comment or note. The new wording hasn't been
  // considered by any suggestion, so an edited event is pending again
  // (editedAt; incorporatedAt cleared — see feedbackStatus). Empty text is
  // refused: delete the event instead.
  const updateEventText = useCallback(
    (id, text) => {
      const trimmed = typeof text === 'string' ? text.trim() : '';
      if (!trimmed) return;
      updateEvents((prev) => {
        const target = prev.find((e) => e.id === id);
        if (!isEditableFeedback(target) || target.text === trimmed) return prev;
        return prev.map((e) => {
          if (e.id !== id) return e;
          const { incorporatedAt: _reconsider, reopened: _undone, ...rest } = e;
          return { ...rest, text: trimmed, editedAt: Date.now() };
        });
      });
    },
    [updateEvents]
  );

  // Remove every test-run event (and legacy dry-run junk such as
  // "filter said 123" overrides) in one go — the Feedback panel's
  // "Clear test feedback" action.
  const clearTestEvents = useCallback(() => {
    updateEvents((prev) =>
      prev.some(isTestFeedback) ? prev.filter((e) => !isTestFeedback(e)) : prev
    );
  }, [updateEvents]);

  // Mark the events behind an ACCEPTED suggested change as incorporated
  // (SuggestDialog → resolveSuggestionOutcome decides which). `at` is the
  // suggested revision's createdAt, so reverting that revision can find
  // them again. An event already incorporated keeps its original stamp.
  const markIncorporated = useCallback(
    (ids, at = Date.now()) => {
      if (!Array.isArray(ids) || ids.length === 0) return;
      const wanted = new Set(ids);
      updateEvents((prev) => {
        let changed = false;
        const next = prev.map((e) => {
          if (!wanted.has(e.id) || e.incorporatedAt) return e;
          changed = true;
          return { ...e, incorporatedAt: at };
        });
        return changed ? next : prev;
      });
    },
    [updateEvents]
  );

  // A revert undoes the profile revisions created at `undone`. The events they
  // incorporated become pending again, and remember it in `reopened`. When one
  // of those revisions was itself a revert, the events that it reopened are
  // incorporated again, unless the change that used them is undone too.
  const undoIncorporation = useCallback(
    (undone, at = Date.now()) => {
      const isUndone = new Set(undone);
      updateEvents((prev) => {
        let changed = false;
        const next = prev.map((e) => {
          const { incorporatedAt, reopened, ...rest } = e;
          if (incorporatedAt && !isUndone.has(incorporatedAt)) return e;
          if (reopened && isUndone.has(reopened.at) && !isUndone.has(reopened.incorporatedAt)) {
            changed = true;
            return { ...rest, incorporatedAt: reopened.incorporatedAt };
          }
          if (!incorporatedAt) return e;
          changed = true;
          return { ...rest, reopened: { at, incorporatedAt } };
        });
        return changed ? next : prev;
      });
    },
    [updateEvents]
  );

  // Events that can still inform a profile suggestion: pending ones only.
  // Test-run feedback and incorporated events are never included; `cutoff`
  // is the legacy profile.lastFeedbackCutoff (see feedbackStatus).
  const getNewSince = useCallback(
    (cutoff) => events.filter((e) => isPendingFeedback(e, cutoff)),
    [events]
  );

  // Memoized so the returned object is referentially stable across unrelated
  // renders (App.jsx publishes it into the store's reactContext on every
  // render and relies on the reference only changing when events change).
  return useMemo(
    () => ({
      events,
      addStar,
      addDismiss,
      ensureStar,
      ensureDismiss,
      withdrawReaction,
      addPaperComment,
      addGeneralComment,
      recordFilterOverride,
      addScopedFeedback,
      recordAnswer,
      removeEvent,
      updateEventText,
      clearTestEvents,
      markIncorporated,
      undoIncorporation,
      getNewSince,
    }),
    [
      events,
      addStar,
      addDismiss,
      ensureStar,
      ensureDismiss,
      withdrawReaction,
      addPaperComment,
      addGeneralComment,
      recordFilterOverride,
      addScopedFeedback,
      recordAnswer,
      removeEvent,
      updateEventText,
      clearTestEvents,
      markIncorporated,
      undoIncorporation,
      getNewSince,
    ]
  );
}
