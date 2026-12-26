import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import Card from '../ui/Card.jsx';
import DuplicateBadge from '../ui/DuplicateBadge.jsx';
import PaperDetails from '../ui/PaperDetails.jsx';
import ScopedCommentInput from '../feedback/ScopedCommentInput.jsx';
import ReviewGateBanner from '../run/ReviewGateBanner.jsx';
import TestModeBadge from '../ui/TestModeBadge.jsx';
import { focusByArrowKey } from '../ui/arrowKeyFocus.js';
import { ROW_TINT as SHARED_ROW_TINT, SEMANTIC_COLORS } from '../ui/ActionPill.jsx';
import {
  COMMENT_CANCEL_BUTTON_STYLE,
  COMMENT_SAVE_BUTTON_STYLE,
} from '../ui/commentButtonStyles.js';

const BUCKET_PLACEHOLDERS = {
  YES: 'e.g., "Lots of pure theory today. I\'m more interested in applied work this quarter." Or: "I expected one or two papers on diffusion models, which I follow." Or: "Too many marginal papers. Please be stricter about novelty."',
  MAYBE:
    'e.g., "Most of these should have been NO. Please be stricter." Or: "I would move most of these to YES. The filter is too cautious here." Or: "MAYBE is right for these. I am uncertain about them too."',
  NO: 'e.g., "I expected more of these to reach scoring." Or: "These are clearly off-topic, so the filter is right." Or: "Several borderline papers were rejected. The methodology criteria are too strict."',
};

// References into the shared semantic palette (components/ui/ActionPill.jsx)
// — the verdict pills use the same green/amber/red the other review surfaces do.
const VERDICT_COLORS = {
  YES: SEMANTIC_COLORS.green,
  MAYBE: SEMANTIC_COLORS.amber,
  NO: SEMANTIC_COLORS.red,
};

// Maps the filter's YES/MAYBE/NO verdict to the shared row-tint palette.
// SHARED_ROW_TINT comes from components/ui/ActionPill.jsx so the three
// review surfaces (filter, score-review, pre-briefing) stay in sync.
const ROW_TINT = {
  YES: SHARED_ROW_TINT.green,
  MAYBE: SHARED_ROW_TINT.amber,
  NO: SHARED_ROW_TINT.mute,
};

function VerdictButton({ option, isActive, disabled, originalVerdict, onClick }) {
  const colors = VERDICT_COLORS[option];
  const wasOriginal = originalVerdict === option;
  return (
    <button
      type="button"
      role="radio"
      // One tab stop a row; the arrow keys reach the other verdicts.
      tabIndex={isActive ? 0 : -1}
      // ≥40px touch target under 768px (shell.css); inert on desktop.
      className="touch-target"
      aria-checked={isActive}
      // Re-click on the active verdict is a handler no-op (not `disabled`):
      // the active option must stay focusable so keyboard users can land on
      // the radiogroup.
      onClick={isActive ? undefined : onClick}
      title={
        isActive
          ? wasOriginal
            ? `Filter said ${option}`
            : `Currently ${option} (overridden)`
          : `Set verdict to ${option}`
      }
      disabled={disabled}
      style={{
        padding: '2px 8px',
        fontSize: '12px',
        textTransform: 'uppercase',
        letterSpacing: '0.05em',
        borderRadius: '9999px',
        border: `1px solid ${isActive ? colors.border : 'var(--aparture-hairline)'}`,
        background: isActive ? colors.bg : 'transparent',
        color: isActive ? colors.color : 'var(--aparture-mute)',
        cursor: disabled ? 'not-allowed' : isActive ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        fontFamily: 'var(--aparture-font-sans)',
        fontWeight: isActive ? 600 : 400,
        transition: 'all 150ms ease',
      }}
    >
      {option}
      {isActive && wasOriginal === false && originalVerdict && (
        <span style={{ marginLeft: '4px' }}>{'\u21C4'}</span>
      )}
    </button>
  );
}

function RowComment({ arxivId, onAddPaperComment }) {
  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState('');

  if (!expanded) {
    return (
      <button
        onClick={() => setExpanded(true)}
        style={{
          background: 'transparent',
          border: 'none',
          color: 'var(--aparture-mute)',
          fontSize: 'var(--aparture-text-xs, 12px)',
          cursor: 'pointer',
          padding: '2px 0',
        }}
      >
        💬 add comment
      </button>
    );
  }

  const save = () => {
    const trimmed = text.trim();
    if (!trimmed) {
      setExpanded(false);
      return;
    }
    onAddPaperComment({ arxivId, text: trimmed });
    setExpanded(false);
    setText('');
  };

  return (
    <div style={{ marginTop: '6px' }}>
      <textarea
        aria-label="Comment on this paper"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={2}
        placeholder="Comment on this paper (optional, no verdict change required)"
        style={{
          width: '100%',
          padding: '6px 10px',
          border: '1px solid var(--aparture-field-border)',
          borderRadius: '4px',
          fontSize: 'var(--aparture-text-xs, 12px)',
          fontFamily: 'var(--aparture-font-sans, inherit)',
        }}
      />
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px', marginTop: '4px' }}>
        <button
          type="button"
          onClick={() => setExpanded(false)}
          style={COMMENT_CANCEL_BUTTON_STYLE}
        >
          Cancel
        </button>
        <button type="button" onClick={save} style={COMMENT_SAVE_BUTTON_STYLE}>
          Save
        </button>
      </div>
    </div>
  );
}

// Memoized: rows re-render only when their own props change, not on every
// filter-batch progress tick that re-renders the surrounding list.
const FilterResultRow = memo(function FilterResultRow({
  paper,
  verdict,
  borderColor,
  processingIsRunning,
  onSetVerdict,
  onAddPaperComment,
}) {
  const overridden = paper.originalVerdict && paper.originalVerdict !== verdict;

  return (
    <div
      data-paper-id={paper.id}
      style={{
        background: ROW_TINT[verdict] ?? 'var(--aparture-bg)',
        borderRadius: '4px',
        padding: 'var(--aparture-space-3)',
        border: `1px solid ${borderColor}`,
        transition: 'background 150ms ease',
      }}
    >
      <div
        className="stack-on-mobile"
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 'var(--aparture-space-3)',
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <h4
            style={{
              fontFamily: 'var(--aparture-font-sans)',
              fontSize: 'var(--aparture-text-sm)',
              fontWeight: 500,
              color: 'var(--aparture-ink)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
            }}
          >
            <span>{paper.title}</span>
            <DuplicateBadge isDuplicate={paper.isDuplicate} firstSeenDate={paper.firstSeenDate} />
          </h4>
          <PaperDetails paper={paper} />
          {paper.filterSummary && (
            <p
              style={{
                fontFamily: 'var(--aparture-font-sans)',
                fontSize: 'var(--aparture-text-xs)',
                color: 'var(--aparture-ink)',
                fontStyle: 'italic',
                marginTop: '8px',
              }}
            >
              {paper.filterSummary}
            </p>
          )}
          {paper.filterJustification && (
            <p
              style={{
                fontFamily: 'var(--aparture-font-sans)',
                fontSize: 'var(--aparture-text-xs)',
                color: 'var(--aparture-mute)',
                marginTop: '4px',
              }}
            >
              <span style={{ fontWeight: 500 }}>Verdict reasoning:</span>{' '}
              {paper.filterJustification}
            </p>
          )}
          {onAddPaperComment && (
            <div style={{ marginTop: '6px' }}>
              <RowComment
                arxivId={paper.arxivId ?? paper.id}
                onAddPaperComment={onAddPaperComment}
              />
            </div>
          )}
        </div>
        <div
          style={{
            display: 'flex',
            flexShrink: 0,
            gap: '4px',
            alignItems: 'center',
          }}
          role="radiogroup"
          // The arrows leave the verdict alone, because a change of verdict
          // moves the paper to another list. Space or Enter sets it.
          onKeyDown={focusByArrowKey}
          aria-label={
            overridden
              ? `Currently ${verdict} (filter said ${paper.originalVerdict}). Click YES, MAYBE, or NO to change.`
              : `Currently ${verdict}. Click YES, MAYBE, or NO to override.`
          }
        >
          {['YES', 'MAYBE', 'NO'].map((option) => (
            <VerdictButton
              key={option}
              option={option}
              isActive={option === verdict}
              disabled={processingIsRunning}
              originalVerdict={paper.originalVerdict}
              onClick={(e) => onSetVerdict(e, paper.id, verdict, option)}
            />
          ))}
        </div>
      </div>
    </div>
  );
});

export default function FilterResultsList({
  filterResults,
  filterSortedPapers,
  // The verdicts come from a test run.
  isTestData = false,
  processing,
  onSetVerdict,
  bucketFeedbackByBucket,
  onBucketFeedback,
  onAddPaperComment,
  onContinueAfterFilter,
  onSkipRemainingGates,
}) {
  // The row of a paper whose verdict changed mounts in another list, and the
  // pill that had the focus is gone. Its new active pill takes the focus.
  const listsRef = useRef(null);
  const movedPaperRef = useRef(null);
  const setVerdict = useCallback(
    (e, paperId, currentVerdict, nextVerdict) => {
      // A click from the keyboard has a click count of 0.
      movedPaperRef.current = { id: paperId, byMouse: e.detail > 0 };
      onSetVerdict(paperId, currentVerdict, nextVerdict);
    },
    [onSetVerdict]
  );
  useLayoutEffect(() => {
    const moved = movedPaperRef.current;
    if (!moved) return;
    movedPaperRef.current = null;
    listsRef.current
      .querySelector(`[data-paper-id="${moved.id}"] [aria-checked="true"]`)
      // A reader who clicked keeps their place in the page.
      ?.focus({ preventScroll: moved.byMouse });
  }, [filterResults]);

  const hasAny =
    filterResults.yes.length > 0 || filterResults.maybe.length > 0 || filterResults.no.length > 0;
  const hasFeedbackProps = onBucketFeedback != null;
  // Still render (for the gate banner) when a continue handler is present, even with no papers/feedback.
  if (!hasAny && !hasFeedbackProps && onContinueAfterFilter == null) return null;

  // Allow verdict overrides during the filter-review pause (the whole
  // point of that gate) even though processing.isRunning is still true.
  const disableOverrides =
    (processing?.isRunning ?? false) && processing?.stage !== 'filter-review';

  // Show ALL papers in each bucket, not just unscored ones. The old
  // layout hid already-scored papers to avoid duplication, but in the
  // sidebar layout filter results and scoring results live on separate
  // views so hiding them just makes the filter output look incomplete.
  const { scoredYesCount, scoredMaybeCount } = filterSortedPapers ?? {
    scoredYesCount: 0,
    scoredMaybeCount: 0,
  };

  const sectionTitleStyle = (color) => ({
    fontFamily: 'var(--aparture-font-sans)',
    fontSize: 'var(--aparture-text-sm)',
    fontWeight: 500,
    marginBottom: '4px',
    color,
  });

  const renderBucketFeedback = (bucket) => {
    if (!onBucketFeedback) return null;
    return (
      <div style={{ marginBottom: '8px' }}>
        <ScopedCommentInput
          scope={{ kind: 'bucket', bucket }}
          triggerLabel="+ feedback on this bucket"
          placeholder={BUCKET_PLACEHOLDERS[bucket]}
          savedText={bucketFeedbackByBucket?.[bucket] ?? ''}
          onSave={({ scope, text }) => onBucketFeedback({ bucket: scope.bucket, text })}
        />
      </div>
    );
  };

  return (
    <>
      {/* Gate banner sits ABOVE the card (outermost), matching the other two
          gates — not nested inside it. */}
      {processing?.stage === 'filter-review' && (
        <div style={{ marginBottom: 'var(--aparture-space-4)' }}>
          <ReviewGateBanner
            title="Review the filter's verdicts before scoring."
            description={`${filterResults.yes.length} YES / ${filterResults.maybe.length} MAYBE / ${filterResults.no.length} NO. Change any verdict below, then continue.`}
            continueLabel="Continue to scoring →"
            onContinue={onContinueAfterFilter}
            onSkipRemaining={onSkipRemainingGates}
          />
        </div>
      )}
      <Card>
        <div
          style={{ display: 'flex', alignItems: 'center', marginBottom: 'var(--aparture-space-4)' }}
        >
          <FileText
            className="w-5 h-5"
            style={{ marginRight: '8px', color: 'var(--aparture-warning-text)' }}
          />
          <h2
            style={{
              fontFamily: 'var(--aparture-font-sans)',
              fontSize: 'var(--aparture-text-xl)',
              fontWeight: 600,
              color: 'var(--aparture-ink)',
            }}
          >
            Filtered Papers
            {filterResults.inProgress && (
              <span
                style={{
                  fontFamily: 'var(--aparture-font-sans)',
                  fontSize: 'var(--aparture-text-sm)',
                  color: 'var(--aparture-mute)',
                  marginLeft: '8px',
                }}
              >
                {/* Before batches are computed, totalBatches is 0 — say
                    "starting…" rather than the impossible "batch 1 of 0". */}
                {(filterResults.totalBatches || 0) > 0
                  ? `(Processing batch ${Math.min(
                      (filterResults.currentBatch || 0) + 1,
                      filterResults.totalBatches
                    )} of ${filterResults.totalBatches})`
                  : '(starting…)'}
              </span>
            )}
          </h2>
          {isTestData && <TestModeBadge label="TEST DATA" />}
        </div>
        {/* After the run the pills re-enable. A click is recorded as feedback
            at once (App.setFilterVerdict), but nothing re-scores, so say so. */}
        {hasAny && !(processing?.isRunning ?? false) && (
          <p
            data-testid="post-run-override-note"
            style={{
              fontFamily: 'var(--aparture-font-sans)',
              fontSize: 'var(--aparture-text-xs)',
              color: 'var(--aparture-mute)',
              margin: '0 0 var(--aparture-space-4) 0',
            }}
          >
            Verdict changes made now are saved as feedback for your profile. They don&apos;t re-run
            this briefing.
          </p>
        )}

        <div
          ref={listsRef}
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--aparture-space-4)' }}
        >
          <div>
            <h3 style={sectionTitleStyle('var(--aparture-success-text)')}>
              {'\u2713'} YES ({filterResults.yes.length})
              {scoredYesCount > 0 && (
                <span
                  style={{
                    fontSize: 'var(--aparture-text-xs)',
                    color: 'var(--aparture-mute)',
                    marginLeft: '8px',
                  }}
                >
                  ({scoredYesCount} scored)
                </span>
              )}
            </h3>
            {renderBucketFeedback('YES')}
            {filterResults.yes.length > 0 && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  maxHeight: '800px',
                  overflowY: 'auto',
                  paddingRight: '8px',
                }}
              >
                {filterResults.yes.map((paper) => (
                  <FilterResultRow
                    key={paper.id}
                    paper={paper}
                    verdict="YES"
                    borderColor="rgba(34,197,94,0.2)"
                    processingIsRunning={disableOverrides}
                    onSetVerdict={setVerdict}
                    onAddPaperComment={onAddPaperComment}
                  />
                ))}
              </div>
            )}
          </div>

          <div>
            <h3 style={sectionTitleStyle('var(--aparture-warning-text)')}>
              ? MAYBE ({filterResults.maybe.length})
              {scoredMaybeCount > 0 && (
                <span
                  style={{
                    fontSize: 'var(--aparture-text-xs)',
                    color: 'var(--aparture-mute)',
                    marginLeft: '8px',
                  }}
                >
                  ({scoredMaybeCount} scored)
                </span>
              )}
            </h3>
            {renderBucketFeedback('MAYBE')}
            {filterResults.maybe.length > 0 && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  maxHeight: '800px',
                  overflowY: 'auto',
                  paddingRight: '8px',
                }}
              >
                {filterResults.maybe.map((paper) => (
                  <FilterResultRow
                    key={paper.id}
                    paper={paper}
                    verdict="MAYBE"
                    borderColor="rgba(245,158,11,0.2)"
                    processingIsRunning={disableOverrides}
                    onSetVerdict={setVerdict}
                    onAddPaperComment={onAddPaperComment}
                  />
                ))}
              </div>
            )}
          </div>

          <div>
            <h3 style={sectionTitleStyle('var(--aparture-danger-text)')}>
              {'\u2717'} NO ({filterResults.no.length} filtered out)
            </h3>
            {renderBucketFeedback('NO')}
            {filterResults.no.length > 0 && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  maxHeight: '600px',
                  overflowY: 'auto',
                  paddingRight: '8px',
                }}
              >
                {filterResults.no.map((paper) => (
                  <FilterResultRow
                    key={paper.id}
                    paper={paper}
                    verdict="NO"
                    borderColor="rgba(239,68,68,0.2)"
                    processingIsRunning={disableOverrides}
                    onSetVerdict={setVerdict}
                    onAddPaperComment={onAddPaperComment}
                  />
                ))}
              </div>
            )}
          </div>

          {(filterResults.yes.length > 0 ||
            filterResults.maybe.length > 0 ||
            filterResults.no.length > 0) && (
            <div
              style={{
                paddingTop: 'var(--aparture-space-3)',
                borderTop: '1px solid var(--aparture-hairline)',
                fontFamily: 'var(--aparture-font-sans)',
                fontSize: 'var(--aparture-text-xs)',
                color: 'var(--aparture-mute)',
                display: 'flex',
                justifyContent: 'space-between',
              }}
            >
              <span>
                Filtered:{' '}
                {filterResults.yes.length + filterResults.maybe.length + filterResults.no.length}{' '}
                papers
              </span>
              <span>
                Remaining to score: {filterResults.yes.length + filterResults.maybe.length}
              </span>
            </div>
          )}
        </div>
      </Card>
    </>
  );
}
