import { useState } from 'react';
import TextArea from '../ui/TextArea.jsx';
import { useGateDraft } from '../run/GateDrafts.jsx';

export default function ScopedCommentInput({
  scope,
  triggerLabel,
  placeholder,
  savedText = '',
  onSave,
}) {
  const [expanded, setExpanded] = useState(false);
  // text tracks in-flight edit state while expanded. When collapsed the
  // component reads savedText directly from props, so text only needs to be
  // current when we transition to expanded. We seed it from savedText on
  // each expand() call (see below) rather than via useEffect to avoid
  // cascading renders.
  const [text, setText] = useState(savedText);

  // Open the editor, seeding the textarea from the current savedText prop so
  // a parent that updated savedText while collapsed (e.g. on a new feedback
  // event) never shows stale text.
  const expand = () => {
    setText(savedText);
    setExpanded(true);
  };

  const handleSave = () => {
    const trimmed = text.trim();
    if (trimmed) onSave({ scope, text: trimmed });
    setExpanded(false);
  };

  useGateDraft(() => {
    if (expanded && text.trim() !== savedText) handleSave();
  });

  if (!expanded && savedText) {
    return (
      <div>
        <button
          onClick={expand}
          style={{
            padding: '5px 12px',
            borderRadius: '12px',
            fontSize: 'var(--aparture-text-xs, 12px)',
            border: '1px solid var(--aparture-info-border)',
            color: 'var(--aparture-info-text)',
            background: 'var(--aparture-info-soft)',
            cursor: 'pointer',
          }}
        >
          ✓ feedback saved
        </button>
        <div
          style={{
            marginTop: '6px',
            fontSize: 'var(--aparture-text-xs, 12px)',
            fontStyle: 'italic',
            color: 'var(--aparture-mute)',
            lineHeight: 1.4,
          }}
        >
          {savedText}
        </div>
      </div>
    );
  }

  if (!expanded) {
    return (
      <button
        onClick={expand}
        style={{
          padding: '5px 12px',
          borderRadius: '12px',
          fontSize: 'var(--aparture-text-xs, 12px)',
          border: '1px dashed var(--aparture-border)',
          color: 'var(--aparture-mute)',
          background: 'transparent',
          cursor: 'pointer',
        }}
      >
        {triggerLabel}
      </button>
    );
  }

  const handleCancel = () => {
    setText(savedText);
    setExpanded(false);
  };

  return (
    <div>
      <TextArea
        aria-label={
          scope?.kind === 'bucket'
            ? `Feedback on the ${scope.bucket} bucket`
            : scope?.kind === 'score-review'
              ? 'Feedback on this scoring round'
              : 'Feedback on this run'
        }
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        rows={3}
        style={{ minHeight: 'unset' }}
      />
      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          gap: '8px',
          marginTop: '8px',
        }}
      >
        <button
          onClick={handleCancel}
          style={{
            padding: '4px 12px',
            fontSize: 'var(--aparture-text-xs, 12px)',
            borderRadius: '6px',
            border: '1px solid var(--aparture-hairline)',
            background: 'var(--aparture-surface)',
            color: 'var(--aparture-ink)',
            cursor: 'pointer',
          }}
        >
          cancel
        </button>
        <button
          onClick={handleSave}
          style={{
            padding: '4px 12px',
            fontSize: 'var(--aparture-text-xs, 12px)',
            borderRadius: '6px',
            background: '#f59e0b',
            color: 'var(--aparture-on-status)',
            border: 'none',
            cursor: 'pointer',
          }}
        >
          save
        </button>
      </div>
    </div>
  );
}
