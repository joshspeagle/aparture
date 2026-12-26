import { useMemo, useState } from 'react';
import { useAnalyzerStore } from '../../stores/analyzerStore.js';
import { isPendingFeedback, isTestFeedback } from '../../lib/profile/feedbackStatus.js';
import FeedbackHeader from './FeedbackHeader.jsx';
import GeneralCommentInput from './GeneralCommentInput.jsx';
import ScopedCommentInput from './ScopedCommentInput.jsx';
import FeedbackFilters from './FeedbackFilters.jsx';
import FeedbackTimeline from './FeedbackTimeline.jsx';
import FeedbackEmptyState from './FeedbackEmptyState.jsx';

const BRIEFING_GENERAL_PLACEHOLDER =
  'e.g., "Theme 2 grouping is wrong — different topics." Or: "Exec summary missed the methodology angle." Or: "Lead with the diffusion-models cluster next time." Or: "Briefing nailed it."';

const RUN_FEEDBACK_PLACEHOLDER =
  'e.g., "Felt narrow this week — I expected more cosmology." Or: "Scoring was too compressed — everything scored 6-7." Or: "Quantum-info was over-filtered." Or: "Filter felt too aggressive overall." Or: "Run felt right — keep it as is."';

export default function FeedbackPanel({
  events,
  cutoff,
  briefingId,
  onAddGeneralComment,
  onSuggestClick,
  profileDirty = false,
  lastFeedbackCutoff,
  runFeedbackSavedText,
  onRunFeedback,
  isCurrentBriefing = true,
  onClearTestEvents,
  onRemoveEvent,
  onUpdateEventText,
}) {
  // The newest briefing this panel opened under. A briefing that finishes
  // while the reader writes a run note must not take the open box away.
  const [runNoteBriefingId, setRunNoteBriefingId] = useState(null);
  if (isCurrentBriefing && runNoteBriefingId !== briefingId) setRunNoteBriefingId(briefingId);
  const offersRunNote = isCurrentBriefing || runNoteBriefingId === briefingId;

  const [filters, setFilters] = useState({
    type: 'all',
    newOnly: false,
    dateRange: 'all',
  });

  // Housekeeping actions fall back to the feedback hook App publishes into
  // the store's reactContext, so they work without threading new props
  // through MainArea. (The selected methods are stable useCallbacks.)
  const storeClearTestEvents = useAnalyzerStore((s) => s.reactContext?.feedback?.clearTestEvents);
  const storeRemoveEvent = useAnalyzerStore((s) => s.reactContext?.feedback?.removeEvent);
  const storeUpdateEventText = useAnalyzerStore((s) => s.reactContext?.feedback?.updateEventText);
  const clearTestEvents = onClearTestEvents ?? storeClearTestEvents;
  const removeEvent = onRemoveEvent ?? storeRemoveEvent;
  const updateEventText = onUpdateEventText ?? storeUpdateEventText;

  const counts = useMemo(() => {
    const testCount = events.filter(isTestFeedback).length;
    return {
      newCount: events.filter((e) => isPendingFeedback(e, cutoff)).length,
      totalCount: events.length - testCount,
      testCount,
    };
  }, [events, cutoff]);

  const hasEvents = events.length > 0;

  return (
    <section
      style={{
        background: 'var(--aparture-surface)',
        border: '1px solid var(--aparture-hairline)',
        borderRadius: '8px',
        padding: 'var(--aparture-space-6)',
        marginBottom: 'var(--aparture-space-6)',
      }}
    >
      <FeedbackHeader
        newCount={counts.newCount}
        totalCount={counts.totalCount}
        testCount={counts.testCount}
        onSuggestClick={onSuggestClick}
        profileDirty={profileDirty}
        lastFeedbackCutoff={lastFeedbackCutoff}
      />

      {/* Run-scope feedback is date-bound to today's run, so an archived
          briefing never shows (or stamps) today's run note. */}
      {onRunFeedback && offersRunNote && (
        <div style={{ marginBottom: 'var(--aparture-space-3, 12px)' }}>
          <ScopedCommentInput
            scope={{ kind: 'run' }}
            triggerLabel="+ feedback on this run"
            placeholder={RUN_FEEDBACK_PLACEHOLDER}
            savedText={runFeedbackSavedText}
            onSave={({ text }) => onRunFeedback(text)}
          />
        </div>
      )}

      <div style={{ marginBottom: 'var(--aparture-space-4)' }}>
        <GeneralCommentInput
          onSave={(text) => onAddGeneralComment?.(text, briefingId)}
          placeholder={BRIEFING_GENERAL_PLACEHOLDER}
        />
      </div>

      <div style={{ marginBottom: 'var(--aparture-space-4)' }}>
        <FeedbackFilters filters={filters} onFiltersChange={setFilters} />
      </div>

      {hasEvents ? (
        <FeedbackTimeline
          events={events}
          filters={filters}
          cutoff={cutoff}
          onClearTestEvents={clearTestEvents}
          onRemoveEvent={removeEvent}
          onUpdateEventText={updateEventText}
        />
      ) : (
        <FeedbackEmptyState />
      )}
    </section>
  );
}
