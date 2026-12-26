// components/shell/MainArea.jsx
// Routes activeView to the correct content panel.

import { memo, useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Unlock } from 'lucide-react';
import BriefingCard from '../briefing/BriefingCard.jsx';
import BriefingView from '../briefing/BriefingView.jsx';
import ProposalsCard from '../profile/ProposalsCard.jsx';
import { summarizeAudit } from '../briefing/BriefingHeader.jsx';
import GenerationDetails, { AUDIT_SECTION_ID } from '../briefing/GenerationDetails.jsx';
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
import ViewErrorBoundary from './ViewErrorBoundary.jsx';
import { useAnalyzerStore } from '../../stores/analyzerStore.js';
import { isTestResults } from '../../lib/analyzer/runInfo.js';
import { isTestRunEntry } from '../../lib/briefing/buildIndexEntry.js';

// Memoized below (see the default export): App subscribes to
// high-frequency store slices (processing/statusLog, filterResults), so
// anything that keeps ~70 props referentially stable across those ticks
// lets whole subtrees skip re-rendering.
function MainArea({
  activeView,
  // For briefing views
  selectedEntry,
  selectedStatus,
  selectedError,
  onRetryLoadBriefing,
  onRemoveOrphanBriefing,
  currentBriefing,
  results,
  feedbackEvents,
  onStar,
  onDismiss,
  onAddComment,
  onAnswer,
  // Profile proposals that wait for a decision; onSuggestClick opens them.
  pendingProposals = null,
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

  const [detailsOpen, setDetailsOpen] = useState(false);
  const showAudit = () => {
    // The panel has to be on the page before it can be scrolled to.
    flushSync(() => setDetailsOpen(true));
    const section = document.getElementById(AUDIT_SECTION_ID);
    section?.focus({ preventScroll: true });
    section?.scrollIntoView?.({ block: 'start' });
  };

  // The profile editor holds unsaved text. A committed change would replace it,
  // so the actions that change the profile are off.
  const profileDirty = draftContent !== (profile?.content ?? '');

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
          disabled={disabled || profileDirty}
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
            isTestData={isTestResults(results)}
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
                    placeholder='e.g., "Lots of pure theory today. I would rank the applied papers higher." Or: "The top papers look right, and I starred one below them that deserves a full read." Or: "The scores are too close together, and many borderline papers look interesting."'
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
            processingTiming={processingTiming}
            results={results}
            processing={processing}
            onExport={onExport}
          />

          {/* End-of-run summary for papers skipped when Playwright is
              unavailable. Returns null when empty. */}
          <ReCaptchaSummaryCard skipped={skippedDueToRecaptcha} />
          <RefusalSummaryCard refusals={refusals} />

          <BriefingCard
            results={results}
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
        <WelcomeView
          profile={profile}
          config={config}
          testState={testState}
          onNavigate={onNavigate}
        />
      </div>
    );
  }

  // Both views below show one briefing, which App loads asynchronously. While
  // it loads (or during a view switch) selectedEntry may be null or stale.
  if (activeView.startsWith('pipeline:') || activeView.startsWith('briefing:')) {
    const entryKey = activeView.slice(activeView.indexOf(':') + 1);
    if (selectedStatus === 'not-found') {
      return renderBriefingNotFound(entryKey, onRemoveOrphanBriefing);
    }
    if (selectedStatus === 'error') {
      return renderBriefingLoadError(selectedError, onRetryLoadBriefing);
    }
    if (!selectedEntry || selectedEntry.id !== entryKey) {
      return (
        <div className="briefing-surface">
          <p style={{ color: 'var(--aparture-mute)', fontFamily: 'var(--aparture-font-sans)' }}>
            Loading…
          </p>
        </div>
      );
    }
  }

  // Pipeline details view — paired with a briefing via "pipeline:<id>"
  if (activeView.startsWith('pipeline:')) {
    return (
      <PipelineArchiveView
        entry={selectedEntry}
        onBack={() => onNavigate?.(`briefing:${selectedEntry.id}`)}
      />
    );
  }

  // Briefing view — matched by "briefing:<id>" pattern
  if (activeView.startsWith('briefing:')) {
    const entry = selectedEntry;

    return (
      <div className="briefing-surface">
        <BriefingView
          briefing={entry.briefing}
          testMode={isTestRunEntry(entry)}
          samplePapers={entry.generationMetadata?.minimalTest ?? false}
          audit={summarizeAudit(entry.generationMetadata)}
          onShowAudit={showAudit}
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
          quickSummariesById={entry.quickSummariesById}
          fullReportsById={entry.fullReportsById}
          figuresById={entry.figuresById}
          feedbackEvents={feedbackEvents}
          onStar={onStar}
          onDismiss={onDismiss}
          onAddComment={onAddComment}
        />

        {/* Proposals the editor prepared after the latest briefing. */}
        {entry.id === currentBriefing?.id && (
          <ProposalsCard
            pending={pendingProposals}
            onReview={onSuggestClick}
            profileDirty={profileDirty}
          />
        )}

        <GenerationDetails
          generationMetadata={entry.generationMetadata}
          open={detailsOpen}
          onOpenChange={setDetailsOpen}
        />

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
            profileDirty={profileDirty}
            lastFeedbackCutoff={lastFeedbackCutoff}
            runFeedbackSavedText={runFeedbackSavedText}
            onRunFeedback={onRunFeedback}
            isCurrentBriefing={entry.id === currentBriefing?.id}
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

function MainAreaWithBoundary(props) {
  // Every page opens at its top. This is a layout effect because a review gate
  // scrolls itself into view in a normal effect, which has to come later.
  useLayoutEffect(() => {
    const main = document.querySelector('.shell-main');
    if (main) main.scrollTop = 0;
    // On a phone the whole document scrolls (styles/shell.css).
    document.documentElement.scrollTop = 0;
  }, [props.activeView]);

  return (
    <ViewErrorBoundary view={props.activeView}>
      <MainArea {...props} />
    </ViewErrorBoundary>
  );
}

export default memo(MainAreaWithBoundary);

// A briefing page without a briefing: a heading, an explanation, one action.
function briefingMessage({ title, children, actionLabel, onAction }) {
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
        <p style={{ margin: 0, fontWeight: 600 }}>{title}</p>
        <p style={{ marginTop: 'var(--aparture-space-3)', color: 'var(--aparture-mute)' }}>
          {children}
        </p>
        {onAction && (
          <Button
            variant="secondary"
            onClick={onAction}
            style={{ marginTop: 'var(--aparture-space-4)' }}
          >
            {actionLabel}
          </Button>
        )}
      </div>
    </div>
  );
}

// The index lists a briefing whose disk file is missing (404 from
// /api/briefings/[id]). Removal takes it off the local index alone.
function renderBriefingNotFound(entryKey, onRemoveOrphanBriefing) {
  return briefingMessage({
    title: 'This briefing isn’t on disk.',
    children: (
      <>
        The sidebar lists it, but <code>reports/briefings/</code> has no file for it.
      </>
    ),
    actionLabel: 'Remove from list',
    onAction: onRemoveOrphanBriefing && (() => onRemoveOrphanBriefing(entryKey)),
  });
}

function renderBriefingLoadError(error, onRetry) {
  return briefingMessage({
    title: 'This briefing could not be loaded.',
    children: (
      <>
        The request failed with &ldquo;{error}&rdquo;. The briefing file is unchanged. Check that
        the server is running, then try again.
      </>
    ),
    actionLabel: 'Try again',
    onAction: onRetry,
  });
}
