// components/run/ProgressTimeline.jsx
// Six-stage vertical timeline for live pipeline progress.
// Reads processing state from the Zustand store and maps internal
// pipeline stages to user-facing labels with status icons.

import { useAnalyzerStore } from '../../stores/analyzerStore.js';
import { reportCounts } from '../../lib/analyzer/exportReport.js';
import { judgedPapers } from '../../lib/analyzer/judgedPapers.js';
import { briefingStamp, resultsStamp, runKey } from '../../lib/analyzer/runInfo.js';
import Card from '../ui/Card.jsx';
import PlaywrightNotice from './PlaywrightNotice.jsx';

// Map internal pipeline stages to timeline stage indices.
// Pipeline stages: idle → fetching → Filtering → initial-scoring → selecting → deep-analysis → synthesizing → complete
const STAGE_ORDER = ['fetch', 'filter', 'score', 'postprocess', 'analyze', 'synthesize'];

// While the pipeline waits at a review gate, the stage before the gate is
// done and the stage after it has not started: it is waiting on the reader,
// not running. Map each gate to the stage it holds back.
const REVIEW_HOLDS = {
  'filter-review': 2, // score
  'score-review': 4, // analyze
  'pre-briefing-review': 5, // synthesize
};

function resolveStageIndex(pipelineStage) {
  if (pipelineStage in REVIEW_HOLDS) return REVIEW_HOLDS[pipelineStage];
  const map = {
    idle: -1,
    fetching: 0,
    Filtering: 1,
    'filter-review': 1, // paused between filter and scoring
    'initial-scoring': 2,
    'Post-Processing': 3, // between scoring and deep analysis
    selecting: 3,
    'score-review': 3, // paused between scoring and deep analysis
    'deep-analysis': 4,
    'pre-briefing-review': 5, // paused between analysis and briefing
    synthesizing: 5,
    complete: 6, // past all stages
  };
  return map[pipelineStage] ?? -1;
}

function stageStatus(stageIndex, currentIndex, isRunning, isReview) {
  if (stageIndex < currentIndex) return 'done';
  if (stageIndex === currentIndex && isReview) return 'waiting';
  if (stageIndex === currentIndex && isRunning) return 'running';
  return 'pending';
}

function StageIcon({ status }) {
  const styles = {
    done: {
      color: 'var(--aparture-success-text)', // green
      fontSize: 'var(--aparture-text-lg)',
      lineHeight: 1,
    },
    running: {
      color: 'var(--aparture-warning-text)', // amber
      fontSize: 'var(--aparture-text-lg)',
      lineHeight: 1,
    },
    waiting: {
      color: 'var(--aparture-warning-text)', // amber: needs the reader's attention
      fontSize: 'var(--aparture-text-lg)',
      lineHeight: 1,
    },
    pending: {
      color: 'var(--aparture-mute)',
      fontSize: 'var(--aparture-text-lg)',
      lineHeight: 1,
    },
  };

  const icons = {
    done: '\u2713',
    running: '\u25cf',
    waiting: '\u25d0',
    pending: '\u25cb',
  };

  return <span style={styles[status]}>{icons[status]}</span>;
}

function buildStageLabel(stageKey, status, progress, filterResults, results) {
  const labels = {
    fetch: {
      pending: 'Fetch papers',
      running:
        progress.total > 0
          ? `Fetching papers from ${progress.total} categories`
          : 'Fetching papers...',
      done: (() => {
        const totalPapers = results?.allPapers?.length ?? 0;
        return `${totalPapers} papers fetched`;
      })(),
    },
    filter: {
      pending: 'Filter papers',
      running: 'Filtering papers...',
      done: (() => {
        const y = filterResults?.yes?.length ?? 0;
        const m = filterResults?.maybe?.length ?? 0;
        const n = filterResults?.no?.length ?? 0;
        return `${y} YES / ${m} MAYBE / ${n} NO`;
      })(),
    },
    score: {
      pending: 'Score abstracts',
      running:
        progress.total > 0
          ? `Scoring abstracts (${progress.current}/${progress.total})...`
          : 'Scoring abstracts...',
      done: (() => {
        const count = judgedPapers(results).length;
        const zeros = count - (results?.scoredPapers?.length ?? 0);
        return `${count} papers scored${zeros > 0 ? `, ${zeros} of them 0.0` : ''}`;
      })(),
    },
    postprocess: {
      pending: 'Post-process scores',
      running: 'Post-processing scores...',
      done: 'Scores post-processed',
    },
    analyze: {
      pending: 'Analyze PDFs',
      running:
        progress.total > 0
          ? `Analyzing PDFs (${progress.current}/${progress.total})...`
          : 'Analyzing PDFs...',
      done: (() => {
        const count = results?.finalRanking ? reportCounts(results).analyzed : 0;
        return `${count} ${count === 1 ? 'paper' : 'papers'} analyzed`;
      })(),
    },
    synthesize: {
      pending: 'Generate briefing',
      running: 'Generating briefing...',
      done: 'Briefing generated',
    },
  };

  if (status === 'waiting') return WAITING_LABELS[stageKey] ?? 'Waiting for your review below';
  return labels[stageKey]?.[status] ?? stageKey;
}

const WAITING_LABELS = {
  score: 'Waiting for you to review the filter results below',
  analyze: 'Waiting for you to review the scores below',
  synthesize: 'Waiting for you to continue to the briefing below',
};

export default function ProgressTimeline({ children }) {
  const processing = useAnalyzerStore((s) => s.processing);
  const filterResults = useAnalyzerStore((s) => s.filterResults);
  const results = useAnalyzerStore((s) => s.results);
  const skippedDueToRecaptcha = useAnalyzerStore((s) => s.skippedDueToRecaptcha);

  const isRunning = processing.isRunning;
  const isReview = processing.stage in REVIEW_HOLDS;
  // A run also completes when its briefing failed or was stopped.
  const currentBriefing = useAnalyzerStore((s) => s.reactContext.currentBriefing);
  // Results from before runs had IDs cannot be matched with a briefing.
  const hasRunId = Boolean(results?.runId);
  const lacksBriefing =
    processing.stage === 'complete' &&
    hasRunId &&
    runKey(briefingStamp(currentBriefing)) !== runKey(resultsStamp(results));
  const currentIndex = lacksBriefing
    ? STAGE_ORDER.indexOf('synthesize')
    : resolveStageIndex(processing.stage);

  const timelineStyle = {
    display: 'flex',
    flexDirection: 'column',
    gap: 0,
    padding: 'var(--aparture-space-6) 0',
  };

  const stageRowStyle = {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 'var(--aparture-space-4)',
    position: 'relative',
  };

  const iconColumnStyle = {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    width: '24px',
    flexShrink: 0,
  };

  const connectorStyle = (status) => ({
    width: '2px',
    height: '24px',
    background: status === 'done' ? '#22c55e' : 'var(--aparture-hairline)',
  });

  const labelStyle = (status) => ({
    fontFamily: 'var(--aparture-font-sans)',
    fontSize: 'var(--aparture-text-sm)',
    color:
      status === 'done'
        ? 'var(--aparture-ink)'
        : status === 'running' || status === 'waiting'
          ? 'var(--aparture-warning-text)'
          : 'var(--aparture-mute)',
    fontWeight: status === 'running' || status === 'waiting' ? 600 : 400,
    padding: 'var(--aparture-space-1) 0',
    lineHeight: 1.5,
  });

  const headerStyle = {
    fontFamily: 'var(--aparture-font-sans)',
    fontSize: 'var(--aparture-text-lg)',
    fontWeight: 600,
    color: 'var(--aparture-ink)',
    marginBottom: 'var(--aparture-space-4)',
  };

  return (
    <div>
      <div style={headerStyle}>Pipeline</div>
      <Card>
        <div style={timelineStyle}>
          {STAGE_ORDER.map((stageKey, idx) => {
            const status = stageStatus(idx, currentIndex, isRunning, isReview);
            const isLast = idx === STAGE_ORDER.length - 1;
            let label = null;
            if (isLast && lacksBriefing) label = 'No briefing for this run';
            else if (isLast && status === 'done' && !hasRunId) label = 'Run finished';
            else
              label = buildStageLabel(
                stageKey,
                status,
                processing.progress,
                filterResults,
                results
              );

            return (
              <div key={stageKey}>
                <div style={stageRowStyle}>
                  <div style={iconColumnStyle}>
                    <StageIcon status={status} />
                    {!isLast && <div style={connectorStyle(status)} />}
                  </div>
                  <div style={labelStyle(status)}>{label}</div>
                </div>

                {/* Playwright-unavailable notices — rendered inline inside the
                    PDF-analysis stage detail area, one per skipped paper. */}
                {stageKey === 'analyze' && skippedDueToRecaptcha.length > 0 && (
                  <div
                    style={{
                      marginLeft: '40px',
                      marginTop: 'var(--aparture-space-2)',
                      marginBottom: 'var(--aparture-space-2)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 'var(--aparture-space-2)',
                    }}
                  >
                    {skippedDueToRecaptcha.map((paper) => (
                      <PlaywrightNotice
                        key={paper.id ?? paper.arxivId}
                        arxivId={paper.arxivId}
                        title={paper.title}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Progress bar when actively running (not while waiting at a gate) */}
        {isRunning && !isReview && processing.progress.total > 0 && (
          <div style={{ marginTop: 'var(--aparture-space-4)' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontFamily: 'var(--aparture-font-sans)',
                fontSize: 'var(--aparture-text-xs)',
                color: 'var(--aparture-mute)',
                marginBottom: '4px',
              }}
            >
              <span>Progress</span>
              <span>
                {processing.progress.current} / {processing.progress.total}
              </span>
            </div>
            <div
              style={{
                width: '100%',
                height: '4px',
                background: 'var(--aparture-hairline)',
                borderRadius: '2px',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${processing.progress.total > 0 ? Math.round((processing.progress.current / processing.progress.total) * 100) : 0}%`,
                  height: '100%',
                  background: 'var(--aparture-accent)',
                  transition: 'width 300ms ease',
                }}
              />
            </div>
          </div>
        )}

        {/* Activity log — informational progress messages */}
        {processing.statusLog.length > 0 && (
          <div
            style={{
              marginTop: 'var(--aparture-space-4)',
              padding: 'var(--aparture-space-3)',
              background: 'var(--aparture-bg)',
              border: '1px solid var(--aparture-hairline)',
              borderRadius: '4px',
            }}
          >
            <div
              style={{
                fontFamily: 'var(--aparture-font-sans)',
                fontSize: 'var(--aparture-text-xs)',
                color: 'var(--aparture-mute)',
                marginBottom: '4px',
              }}
            >
              Activity log ({processing.statusLog.length})
            </div>
            <div
              style={{
                maxHeight: '120px',
                overflowY: 'auto',
                fontFamily: 'var(--aparture-font-mono)',
                fontSize: 'var(--aparture-text-xs)',
                color: 'var(--aparture-mute)',
              }}
            >
              {processing.statusLog.map((entry, idx) => (
                <div key={idx} style={{ marginBottom: '4px' }}>
                  {entry}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Errors — real failures only */}
        {processing.errors.length > 0 && (
          <div
            style={{
              marginTop: 'var(--aparture-space-4)',
              padding: 'var(--aparture-space-3)',
              background: 'var(--aparture-bg)',
              border: '1px solid var(--aparture-accent)',
              borderRadius: '4px',
            }}
          >
            <div
              style={{
                fontFamily: 'var(--aparture-font-sans)',
                fontSize: 'var(--aparture-text-xs)',
                color: 'var(--aparture-accent-text)',
                marginBottom: '4px',
              }}
            >
              Errors ({processing.errors.length})
            </div>
            <div
              style={{
                maxHeight: '120px',
                overflowY: 'auto',
                fontFamily: 'var(--aparture-font-mono)',
                fontSize: 'var(--aparture-text-xs)',
                color: 'var(--aparture-ink)',
              }}
            >
              {processing.errors.map((error, idx) => (
                <div key={idx} style={{ marginBottom: '4px' }}>
                  {error}
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* Render children (ControlPanel, DownloadReportCard, BriefingCard, etc.) */}
      {children}
    </div>
  );
}
