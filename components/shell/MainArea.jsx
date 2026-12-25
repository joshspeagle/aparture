// components/shell/MainArea.jsx
// Routes activeView to the correct content panel.

import { memo } from 'react';
import { Unlock } from 'lucide-react';
import BriefingCard from '../briefing/BriefingCard.jsx';
import BriefingView from '../briefing/BriefingView.jsx';
import ProposalsCard from '../profile/ProposalsCard.jsx';
import { summarizeAudit } from '../briefing/BriefingHeader.jsx';
import GenerationDetails from '../briefing/GenerationDetails.jsx';
import PipelineArchiveView from '../briefing/PipelineArchiveView.jsx';
import Button from '../ui/Button.jsx';
import ControlPanel from '../analyzer/ControlPanel.jsx';
import ProgressTimeline from '../run/ProgressTimeline.jsx';
import ReCaptchaSummaryCard from '../run/ReCaptchaSummaryCard.jsx';
import RefusalSummaryCard from '../run/RefusalSummaryCard.jsx';
import AnalysisResultsList from '../results/AnalysisResultsList.jsx';
import DownloadReportCard from '../results/DownloadReportCard.jsx';
import FeedbackPanel from '../feedback/FeedbackPanel.jsx';
import FilterResultsList from '../filter/FilterResultsList.jsx';
import ScoreReviewSurface from '../score-review/ScoreReviewSurface.jsx';
import ScopedCommentInput from '../feedback/ScopedCommentInput.jsx';
import NotebookLMCard, { SavedEpisodeCard } from '../notebooklm/NotebookLMCard.jsx';
import StarterTemplatePicker from '../profile/StarterTemplatePicker.jsx';
import YourProfile from '../profile/YourProfile.jsx';
import SettingsPanel from '../settings/SettingsPanel.jsx';
import WelcomeView from '../welcome/WelcomeView.jsx';
import PreBriefingGate from './PreBriefingGate.jsx';
import { useAnalyzerStore } from '../../stores/analyzerStore.js';

// Memoized below (see `export default memo(MainArea)`): App subscribes to
// high-frequency store slices (processing/statusLog, filterResults), so
// anything that keeps ~70 props referentially stable across those ticks
// lets whole subtrees skip re-rendering.
function MainArea({
  activeView,
  // For briefing views
  selectedEntry,
  selectedStatus,
  onRemoveOrphanBriefing,
  currentBriefing,
  quickSummariesById,
  fullReportsById,
  results,
  feedbackEvents,
  onStar,
  onDismiss,
  onAddComment,
  onAnswer,
  // Profile proposals prepared after a briefing, and how to open them.
  pendingProposals = null,
  onReviewProposals,
  // For profile view
  profile,
  updateProfile,
  updateNotes,
  revertToRevision,
  clearHistory,
  migrationNotice,
  dismissMigrationNotice,
  draftContent,
  setDraftContent,
  newFeedback,
  onSuggestClick,
  disabled,
  // Named profiles
  profiles,
  activeProfileName,
  onSaveProfileAs,
  onSwitchProfile,
  onDeleteProfile,
  onRenameProfile,
  // For settings view
  config,
  setConfig,
  processing,
  // Pipeline view
  testState,
  processingTiming,
  filterResults,
  filterSortedPapers,
  abstractOnlyPapers,
  renderPaperCard,
  catchUp,
  onStart,
  onPause,
  onResume,
  onStop,
  onReset,
  onRunDryRun,
  onRunMinimalTest,
  onExport,
  onSetVerdict,
  bucketFeedbackByBucket,
  onBucketFeedback,
  scoreReviewFeedbackSavedText,
  onScoreReviewFeedback,
  onAddPaperComment,
  onSkipRemainingGates,
  onContinueAfterFilter,
  onContinueAfterScoreReview,
  onAddMSPaperComment,
  onContinueAfterReview,
  msStarredIds,
  msDismissedIds,
  onMSStar,
  onMSDismiss,
  // Briefing card (generate button)
  synthesizing,
  synthesisError,
  briefingCheckResult,
  briefingStage,
  onGenerateBriefing,
  // Feedback panel
  feedbackCutoff,
  lastFeedbackCutoff,
  runFeedbackSavedText,
  onRunFeedback,
  onAddGeneralComment,
  onPromotePaper,
  // NotebookLM
  podcastDuration,
  setPodcastDuration,
  notebookLMModel,
  setNotebookLMModel,
  notebookLMGenerating,
  notebookLMStatus,
  notebookLMContent,
  onGenerateNotebookLM,
  // Navigation (for paired briefing ↔ pipeline views)
  onNavigate,
  // Logout
  onLogout,
}) {
  // End-of-run summary: papers skipped because Playwright isn't installed.
  // Read once so the pipeline view can render ReCaptchaSummaryCard below
  // DownloadReportCard.
  const skippedDueToRecaptcha = useAnalyzerStore((s) => s.skippedDueToRecaptcha);
  const refusals = useAnalyzerStore((s) => s.refusals);

  // Profile view
  if (activeView === 'profile') {
    return (
      <div className="config-surface">
        {/* First-run starter templates — renders only while the profile is
            still the untouched shipped template and hasn't been dismissed. */}
        <StarterTemplatePicker
          profile={profile}
          updateProfile={updateProfile}
          setConfig={setConfig}
          disabled={disabled}
        />
        <YourProfile
          profile={profile}
          updateProfile={updateProfile}
          updateNotes={updateNotes}
          migrationNotice={migrationNotice}
          dismissMigrationNotice={dismissMigrationNotice}
          revertToRevision={revertToRevision}
          clearHistory={clearHistory}
          newFeedback={newFeedback}
          onSuggestClick={onSuggestClick}
          draftContent={draftContent}
          setDraftContent={setDraftContent}
          disabled={disabled}
          profiles={profiles}
          activeProfileName={activeProfileName}
          saveAs={onSaveProfileAs}
          switchTo={onSwitchProfile}
          deleteProfile={onDeleteProfile}
          renameProfile={onRenameProfile}
        />
      </div>
    );
  }

  // Settings view
  if (activeView === 'settings') {
    return (
      <div className="config-surface">
        <SettingsPanel config={config} setConfig={setConfig} processing={processing} />
        {/* Logout button at bottom of settings */}
        <div style={{ marginTop: 'var(--aparture-space-6)' }}>
          <button
            onClick={onLogout}
            style={{
              fontFamily: 'var(--aparture-font-sans)',
              fontSize: 'var(--aparture-text-sm)',
              fontWeight: 500,
              color: 'var(--aparture-ink)',
              background: 'var(--aparture-surface)',
              border: '1px solid var(--aparture-hairline)',
              borderRadius: '4px',
              padding: '8px 12px',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              transition: 'all 150ms ease',
            }}
          >
            <Unlock className="w-4 h-4" />
            Logout
          </button>
        </div>
      </div>
    );
  }

  // Pipeline view — ProgressTimeline + ControlPanel + results + reports.
  if (activeView === 'pipeline') {
    // The scored/analyzed papers list. At the pre-briefing gate it becomes the
    // reviewed content the gate banner heads (wrapped by <PreBriefingGate>); at
    // every other stage it renders standalone.
    const analysisResults = (
      <AnalysisResultsList
        results={results}
        testState={testState}
        processing={processing}
        abstractOnlyPapers={abstractOnlyPapers}
        renderPaperCard={renderPaperCard}
      />
    );
    return (
      <div className="config-surface">
        <ProgressTimeline>
          {/* Controls */}
          <div style={{ marginTop: 'var(--aparture-space-6)' }}>
            <ControlPanel
              processing={processing}
              testState={testState}
              config={config}
              catchUp={catchUp}
              onStart={onStart}
              onPause={onPause}
              onResume={onResume}
              onStop={onStop}
              onReset={onReset}
              onRunDryRun={onRunDryRun}
              onRunMinimalTest={onRunMinimalTest}
            />
          </div>

          {/* Filter results — first stage output, shown near the top */}
          <FilterResultsList
            filterResults={filterResults}
            filterSortedPapers={filterSortedPapers}
            testState={testState}
            processing={processing}
            onSetVerdict={onSetVerdict}
            bucketFeedbackByBucket={bucketFeedbackByBucket}
            onBucketFeedback={onBucketFeedback}
            onAddPaperComment={onAddPaperComment}
            onContinueAfterFilter={onContinueAfterFilter}
            onSkipRemainingGates={onSkipRemainingGates}
          />

          {/* Score-review gate surface — shown when pipeline is paused at 'score-review' */}
          {processing.stage === 'score-review' && results.availablePapers && (
            <div style={{ marginTop: 'var(--aparture-space-4)' }}>
              <ScoreReviewSurface
                availablePapers={results.availablePapers}
                maxDeepAnalysis={config?.maxDeepAnalysis ?? 10}
                starredIds={msStarredIds}
                dismissedIds={msDismissedIds}
                onStar={onMSStar}
                onDismiss={onMSDismiss}
                onContinue={onContinueAfterScoreReview}
                onSkipRemaining={onSkipRemainingGates}
                onAddPaperComment={onAddMSPaperComment}
                pdfModel={config?.pdfModel}
                scopedCommentInput={
                  <ScopedCommentInput
                    scope={{ kind: 'score-review' }}
                    triggerLabel="+ feedback on this scoring round"
                    placeholder='e.g., "Lots of pure theory today — I would promote the applied papers over the strict-relevance ranking." Or: "Top-N looks right but I think paper N+3 is a sleeper — starring it." Or: "Scoring spread is too compressed; many borderline ones look genuinely interesting."'
                    savedText={scoreReviewFeedbackSavedText}
                    onSave={({ text }) => onScoreReviewFeedback(text)}
                  />
                }
              />
            </div>
          )}

          {/* Scored / analyzed papers. At the pre-briefing gate (Gate 3) the
              banner heads this list — PreBriefingGate wraps it so the Continue
              control sits above the reviewed content like Gates 1 & 2.
              Otherwise the list stands alone. */}
          {processing.stage === 'pre-briefing-review' ? (
            <PreBriefingGate
              results={results}
              renderPaperCard={renderPaperCard}
              onPromotePaper={onPromotePaper}
              onContinueAfterReview={onContinueAfterReview}
              onSkipRemainingGates={onSkipRemainingGates}
              onAddGeneralComment={onAddGeneralComment}
              config={config}
            >
              {analysisResults}
            </PreBriefingGate>
          ) : (
            analysisResults
          )}

          {/* Report download + briefing generation */}
          <DownloadReportCard
            testState={testState}
            processingTiming={processingTiming}
            results={results}
            processing={processing}
            config={config}
            onExport={onExport}
          />

          {/* End-of-run summary for papers skipped when Playwright is
              unavailable. Returns null when empty. */}
          <ReCaptchaSummaryCard skipped={skippedDueToRecaptcha} />
          <RefusalSummaryCard refusals={refusals} />

          <BriefingCard
            results={results}
            testState={testState}
            synthesizing={synthesizing}
            synthesisError={synthesisError}
            briefingCheckResult={briefingCheckResult}
            briefingStage={briefingStage}
            processing={processing}
            onGenerate={onGenerateBriefing}
          />
        </ProgressTimeline>
      </div>
    );
  }

  // Welcome view
  if (activeView === 'welcome') {
    return (
      <div className="briefing-surface">
        <WelcomeView profile={profile} config={config} testState={testState} />
      </div>
    );
  }

  // Pipeline details view — paired with a briefing via "pipeline:<id>"
  if (activeView.startsWith('pipeline:')) {
    const entryKey = activeView.slice('pipeline:'.length);
    if (selectedStatus === 'not-found') {
      return renderBriefingNotFound(entryKey, onRemoveOrphanBriefing);
    }
    // selectedEntry is async-resolved by App's useSelectedBriefing effect.
    if (!selectedEntry || selectedEntry.id !== entryKey) {
      return (
        <div className="briefing-surface">
          <p style={{ color: 'var(--aparture-mute)', fontFamily: 'var(--aparture-font-sans)' }}>
            Loading…
          </p>
        </div>
      );
    }
    return (
      <PipelineArchiveView
        entry={selectedEntry}
        onBack={() => onNavigate?.(`briefing:${entryKey}`)}
      />
    );
  }

  // Briefing view — matched by "briefing:<id>" pattern
  if (activeView.startsWith('briefing:')) {
    const entryKey = activeView.slice('briefing:'.length);
    if (selectedStatus === 'not-found') {
      return renderBriefingNotFound(entryKey, onRemoveOrphanBriefing);
    }
    // selectedEntry is async-resolved by App's useSelectedBriefing effect.
    // While loading (or during a view switch) selectedEntry may be null or
    // stale; show a loading shim until it matches.
    if (!selectedEntry || selectedEntry.id !== entryKey) {
      return (
        <div className="briefing-surface">
          <p style={{ color: 'var(--aparture-mute)', fontFamily: 'var(--aparture-font-sans)' }}>
            Loading…
          </p>
        </div>
      );
    }
    const entry = selectedEntry;

    return (
      <div className="briefing-surface">
        <BriefingView
          briefing={entry.briefing}
          testMode={entry.generationMetadata?.testMode ?? false}
          audit={summarizeAudit(entry.generationMetadata)}
          editorQuestions={entry.editorQuestions ?? []}
          onAnswer={onAnswer}
          // Append T00:00:00 so the YYYY-MM-DD string parses as LOCAL midnight,
          // not UTC — bare date strings render one day early in UTC-negative
          // timezones (same pattern as SidebarBriefingList.formatBriefingLabel).
          date={new Date(entry.date + 'T00:00:00').toLocaleDateString('en-US', {
            month: 'long',
            day: 'numeric',
            year: 'numeric',
          })}
          briefingDate={entry.date}
          // Prefer the count persisted at generation time — the live results
          // slice reflects whatever run is CURRENTLY in memory, which is
          // wrong for archived briefings. The live fallback only applies to
          // the just-generated current briefing (whose metadata may predate
          // the papersScreened field). Archived entries without the field
          // pass null so BriefingHeader omits the segment instead of
          // rendering a misleading "0 screened".
          papersScreened={
            entry.generationMetadata?.papersScreened ??
            (entry.id === currentBriefing?.id ? (results?.allPapers?.length ?? 0) : null)
          }
          coverage={entry.generationMetadata?.coverage ?? null}
          quickSummariesById={{ ...entry.quickSummariesById, ...quickSummariesById }}
          fullReportsById={{ ...entry.fullReportsById, ...fullReportsById }}
          figuresById={entry.figuresById}
          feedbackEvents={feedbackEvents}
          onStar={onStar}
          onDismiss={onDismiss}
          onAddComment={onAddComment}
        />

        {/* Proposals the editor prepared after the latest briefing. */}
        {entry.id === currentBriefing?.id && (
          <ProposalsCard pending={pendingProposals} onReview={onReviewProposals} />
        )}

        <GenerationDetails generationMetadata={entry.generationMetadata} />

        {entry.pipelineArchive && (
          <div style={{ marginTop: 'var(--aparture-space-4)' }}>
            <Button variant="ghost" onClick={() => onNavigate?.(`pipeline:${entry.id}`)}>
              View pipeline details →
            </Button>
          </div>
        )}

        {/* Feedback panel below briefing */}
        <div id="feedback-panel" style={{ marginTop: 'var(--aparture-space-6)' }}>
          <FeedbackPanel
            events={feedbackEvents}
            cutoff={feedbackCutoff}
            briefingId={entry.id}
            onAddGeneralComment={onAddGeneralComment}
            onSuggestClick={onSuggestClick}
            lastFeedbackCutoff={lastFeedbackCutoff}
            runFeedbackSavedText={runFeedbackSavedText}
            // Run-scope feedback is bound to TODAY's date; under an archived
            // briefing it would render today's note and stamp today's date on
            // save. Only offer it on the current briefing.
            onRunFeedback={entry.id === currentBriefing?.id ? onRunFeedback : null}
          />
        </div>

        {/* NotebookLM card below feedback. The card operates on
            currentBriefing, so only show it when the viewed entry IS the
            current briefing — on archived briefings it would silently
            generate a bundle for the newest briefing instead. An archived
            briefing shows its saved episode, if it has one. */}
        {entry.id === currentBriefing?.id ? (
          <div style={{ marginTop: 'var(--aparture-space-6)' }}>
            <NotebookLMCard
              currentBriefing={currentBriefing}
              podcastDuration={podcastDuration}
              setPodcastDuration={setPodcastDuration}
              notebookLMModel={notebookLMModel}
              setNotebookLMModel={setNotebookLMModel}
              notebookLMGenerating={notebookLMGenerating}
              notebookLMStatus={notebookLMStatus}
              notebookLMContent={notebookLMContent}
              onGenerateNotebookLM={onGenerateNotebookLM}
              processing={processing}
            />
          </div>
        ) : (
          <SavedEpisodeCard entry={entry} />
        )}
      </div>
    );
  }

  // Fallback
  return null;
}

export default memo(MainArea);

// Shared not-found UI: index entry exists but disk file is missing (404 from
// /api/briefings/[id]). Offers to remove the orphan from the local index so
// the briefing list stays consistent with what's actually loadable.
function renderBriefingNotFound(entryKey, onRemoveOrphanBriefing) {
  return (
    <div className="briefing-surface">
      <div
        style={{
          padding: 'var(--aparture-space-6)',
          maxWidth: 600,
          fontFamily: 'var(--aparture-font-sans)',
          color: 'var(--aparture-ink)',
        }}
      >
        <p style={{ margin: 0, fontWeight: 600 }}>This briefing isn’t on disk.</p>
        <p style={{ marginTop: 'var(--aparture-space-3)', color: 'var(--aparture-mute)' }}>
          The sidebar shows it because it’s in your local index, but no matching file lives in{' '}
          <code>reports/briefings/</code>. Most often this means an earlier save failed mid-write
          (atomic rename can fail on Dropbox-on-Windows) or the file was deleted manually.
        </p>
        {onRemoveOrphanBriefing && (
          <Button
            variant="secondary"
            onClick={() => onRemoveOrphanBriefing(entryKey)}
            style={{ marginTop: 'var(--aparture-space-4)' }}
          >
            Remove from list
          </Button>
        )}
      </div>
    </div>
  );
}
