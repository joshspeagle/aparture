import Checkbox from '../../ui/Checkbox.jsx';

export default function ReviewConfirmationSection({ config, setConfig, processing }) {
  return (
    <div
      style={{
        marginTop: 'var(--aparture-space-6)',
        padding: 'var(--aparture-space-4)',
        background: 'var(--aparture-surface)',
        border: '1px solid var(--aparture-hairline)',
        borderRadius: '4px',
      }}
    >
      <p
        style={{
          fontFamily: 'var(--aparture-font-sans)',
          fontSize: 'var(--aparture-text-sm)',
          fontWeight: 600,
          color: 'var(--aparture-ink)',
          marginBottom: 'var(--aparture-space-3)',
        }}
      >
        Review & confirmation
      </p>
      <p
        style={{
          fontFamily: 'var(--aparture-font-sans)',
          fontSize: 'var(--aparture-text-xs)',
          color: 'var(--aparture-mute)',
          marginBottom: 'var(--aparture-space-4)',
        }}
      >
        The run waits at each pause, where you can correct filter verdicts, pick which papers are
        read in full, and leave notes for the briefing.
      </p>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--aparture-space-3)',
        }}
      >
        <Checkbox
          label="Pause after filter to review overrides"
          checked={config.pauseAfterFilter ?? true}
          onChange={(e) => setConfig((prev) => ({ ...prev, pauseAfterFilter: e.target.checked }))}
          disabled={processing.isRunning}
        />
        <Checkbox
          label="Pause before deep analysis"
          checked={config.pauseBeforeDeepAnalysis ?? true}
          onChange={(e) =>
            setConfig((prev) => ({ ...prev, pauseBeforeDeepAnalysis: e.target.checked }))
          }
          disabled={processing.isRunning}
        />
        <Checkbox
          label="Pause before briefing to review scores and add feedback"
          checked={config.pauseBeforeBriefing ?? true}
          onChange={(e) =>
            setConfig((prev) => ({ ...prev, pauseBeforeBriefing: e.target.checked }))
          }
          disabled={processing.isRunning}
        />
        <Checkbox
          label="Auto-retry briefing if hallucination check returns YES"
          checked={config.briefingRetryOnYes ?? true}
          onChange={(e) => setConfig((prev) => ({ ...prev, briefingRetryOnYes: e.target.checked }))}
          disabled={processing.isRunning}
        />
        <Checkbox
          label="Auto-retry briefing if hallucination check returns MAYBE"
          checked={config.briefingRetryOnMaybe ?? false}
          onChange={(e) =>
            setConfig((prev) => ({ ...prev, briefingRetryOnMaybe: e.target.checked }))
          }
          disabled={processing.isRunning}
        />
        <Checkbox
          label="Ask me up to two questions after each briefing when the day's papers expose a gap in my profile"
          checked={config.editorQuestions ?? true}
          onChange={(e) => setConfig((prev) => ({ ...prev, editorQuestions: e.target.checked }))}
          disabled={processing.isRunning}
        />
        <Checkbox
          label="Propose profile changes after a briefing when my recent feedback adds up (one call on the briefing model, and nothing changes until I accept)"
          checked={config.autoProposals ?? true}
          onChange={(e) => setConfig((prev) => ({ ...prev, autoProposals: e.target.checked }))}
          disabled={processing.isRunning}
        />
      </div>
    </div>
  );
}
