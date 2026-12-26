import { useMemo, useState } from 'react';
import Button from '../ui/Button.jsx';
import {
  MAX_NOTE_CHARS,
  MAX_NOTES_PER_SCOPE,
  NOTE_SCOPE_INFO,
  applyNoteChanges,
  cleanText,
  hasRoom,
  isNoteTooLong,
} from '../../lib/profile/editorialNotes.js';
import { applyEdits, locateEdit } from '../../lib/profile/textEdits.js';

/**
 * Why a proposal can no longer be applied, or null when it can. Proposals are
 * kept until the reader decides, and the profile can change before that.
 */
function outdatedReason(change, currentProfile, notes) {
  if (change.note?.action === 'add') {
    return hasRoom(notes, change.note.scope)
      ? null
      : `This note cannot be added because its section already holds ${MAX_NOTES_PER_SCOPE} notes.`;
  }
  if (change.note) {
    return notes.some((n) => n.id === change.noteId)
      ? null
      : 'This change cannot be applied because the note no longer exists.';
  }
  const { problem } = locateEdit(currentProfile ?? '', change.edit);
  if (problem === 'missing') {
    return 'This change cannot be applied because the text it refers to is no longer in your profile.';
  }
  if (problem === 'repeated') {
    return 'This change cannot be applied because the text it refers to occurs more than once in your profile.';
  }
  return null;
}

/**
 * outdatedReason for every change, by id. Accepted retirements count first,
 * because they make room for a new note.
 */
export function outdatedReasons(changes, acceptedIds, currentProfile, notes) {
  const retired = changes.filter((c) => c.note?.action === 'retire' && acceptedIds.has(c.id));
  const remaining = applyNoteChanges(
    notes,
    retired.map((c) => c.source)
  );
  return new Map(
    changes.map((c) => [
      c.id,
      outdatedReason(c, currentProfile, c.note?.action === 'add' ? remaining : notes),
    ])
  );
}

function Warning({ children }) {
  return (
    <span
      style={{
        display: 'block',
        marginTop: '4px',
        fontFamily: 'var(--aparture-font-sans)',
        fontSize: 'var(--aparture-text-xs)',
        color: 'var(--aparture-warning-text)',
      }}
    >
      {children}
    </span>
  );
}

function editTypeLabel(type) {
  if (type === 'replace') return 'Replace';
  if (type === 'insert') return 'Insert';
  if (type === 'delete') return 'Delete';
  return type;
}

function ChangeCard({ change, outdated, checked, onToggle }) {
  const { edit, rationale } = change;
  const showAnchor = edit.type !== 'insert';
  const showContent = edit.type !== 'delete' && edit.content;

  return (
    <label
      style={{
        display: 'flex',
        gap: '12px',
        padding: '12px',
        border: '1px solid var(--aparture-hairline)',
        borderLeft: `3px solid ${checked ? 'var(--aparture-accent)' : 'var(--aparture-hairline)'}`,
        borderRadius: '4px',
        background: checked ? 'rgba(34, 197, 94, 0.04)' : 'var(--aparture-surface)',
        cursor: outdated ? 'default' : 'pointer',
        alignItems: 'flex-start',
      }}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={Boolean(outdated)}
        onChange={onToggle}
        style={{ marginTop: '4px', accentColor: 'var(--aparture-accent)' }}
      />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontFamily: 'var(--aparture-font-sans)',
            fontSize: '12px',
            fontWeight: 600,
            color: 'var(--aparture-mute)',
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
            marginBottom: '4px',
          }}
        >
          {editTypeLabel(edit.type)}
        </div>
        <div
          style={{
            fontFamily: 'var(--aparture-font-mono)',
            fontSize: 'var(--aparture-text-xs)',
            lineHeight: 1.5,
            marginBottom: '6px',
            wordBreak: 'break-word',
          }}
        >
          {showAnchor && (
            <div
              style={{
                background: 'rgba(239, 68, 68, 0.12)',
                color: 'var(--aparture-danger-text)',
                textDecoration: edit.type === 'delete' ? 'line-through' : 'none',
                padding: '2px 4px',
                borderRadius: '2px',
                marginBottom: showContent ? '3px' : 0,
              }}
            >
              {edit.anchor}
            </div>
          )}
          {edit.type === 'insert' && (
            <div
              style={{
                fontSize: '12px',
                color: 'var(--aparture-mute)',
                marginBottom: '3px',
                fontStyle: 'italic',
              }}
            >
              after: &ldquo;{edit.anchor}&rdquo;
            </div>
          )}
          {showContent && (
            <div
              style={{
                background: 'rgba(34, 197, 94, 0.12)',
                color: 'var(--aparture-success-text)',
                padding: '2px 4px',
                borderRadius: '2px',
              }}
            >
              {edit.content}
            </div>
          )}
        </div>
        <div
          style={{
            fontFamily: 'var(--aparture-font-sans)',
            fontSize: 'var(--aparture-text-xs)',
            color: 'var(--aparture-mute)',
            fontStyle: 'italic',
          }}
        >
          {rationale}
        </div>
        {outdated && <Warning>{outdated}</Warning>}
      </div>
    </label>
  );
}

const NOTE_ACTION_LABELS = {
  add: (scope) => `Add a ${NOTE_SCOPE_INFO[scope]?.label.toLowerCase() ?? ''} note`,
  revise: () => 'Revise a note',
  retire: () => 'Retire a note',
};

// One proposed editorial-note change: what it adds, or what it replaces.
function NoteChangeCard({ change, before, outdated, checked, onToggle }) {
  const { action, scope } = change.note ?? {};
  const text = cleanText(change.note?.text);
  const label = (NOTE_ACTION_LABELS[action] ?? (() => 'Change a note'))(scope);
  return (
    <label
      data-testid={`note-change-${change.id}`}
      style={{
        display: 'flex',
        gap: 'var(--aparture-space-3)',
        alignItems: 'flex-start',
        padding: 'var(--aparture-space-3)',
        background: 'var(--aparture-surface)',
        border: '1px solid var(--aparture-hairline)',
        borderRadius: '4px',
        cursor: outdated ? 'default' : 'pointer',
      }}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={Boolean(outdated)}
        onChange={onToggle}
        aria-label={label}
        style={{ marginTop: '4px', accentColor: 'var(--aparture-accent)' }}
      />
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
          fontFamily: 'var(--aparture-font-sans)',
          fontSize: 'var(--aparture-text-xs)',
        }}
      >
        <span style={{ fontWeight: 600, color: 'var(--aparture-ink)' }}>{label}</span>
        {before && (
          <span style={{ color: 'var(--aparture-danger-text)', textDecoration: 'line-through' }}>
            {before}
          </span>
        )}
        {text && <span style={{ color: 'var(--aparture-success-text)' }}>{text}</span>}
        <span style={{ color: 'var(--aparture-mute)', fontStyle: 'italic' }}>
          {change.rationale}
        </span>
        {isNoteTooLong(change.note?.text) && (
          <Warning>
            The suggested note is longer than the limit of {MAX_NOTE_CHARS} characters. It is saved
            as shown here, without its end.
          </Warning>
        )}
        {outdated && <Warning>{outdated}</Warning>}
      </div>
    </label>
  );
}

/**
 * Per-hunk accept/reject diff preview.
 *
 * Props:
 *   - currentProfile: string — the profile text edits will be applied to.
 *   - changes: Array<{id, rationale, edit}> — atomic non-overlapping edits.
 *   - onApply: ({acceptedIds, resultText}) => void — called on Apply click.
 *   - onCancel: () => void — optional, renders a Cancel button next to Apply.
 */
export default function DiffPreview({
  currentProfile,
  changes,
  // Editorial-note changes ({id, rationale, note: {action, scope, text},
  // noteId}) and the reader's current notes, to show what a revise or
  // retire replaces. Ids must not collide with the profile changes'.
  noteChanges = [],
  notes = [],
  onApply,
  onCancel,
}) {
  const safeChanges = useMemo(() => (Array.isArray(changes) ? changes : []), [changes]);
  const safeNoteChanges = useMemo(
    () => (Array.isArray(noteChanges) ? noteChanges : []),
    [noteChanges]
  );
  const allChanges = [...safeChanges, ...safeNoteChanges];
  const [selectedIds, setSelectedIds] = useState(() => new Set(allChanges.map((c) => c.id)));
  const reasons = outdatedReasons(allChanges, selectedIds, currentProfile, notes);
  const applicable = allChanges.filter((c) => !reasons.get(c.id));
  const accepted = applicable.filter((c) => selectedIds.has(c.id));
  const acceptedIds = new Set(accepted.map((c) => c.id));

  const cumulative = applyEdits(
    currentProfile ?? '',
    safeChanges.filter((c) => acceptedIds.has(c.id)).map((c) => c.edit)
  );

  const toggle = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(allChanges.map((c) => c.id)));
  const selectNone = () => setSelectedIds(new Set());

  const count = accepted.length;
  const total = applicable.length;
  const profileCount = safeChanges.filter((c) => acceptedIds.has(c.id)).length;
  const canApply = count > 0;

  const handleApply = () => {
    if (!onApply) return;
    onApply({ acceptedIds: accepted.map((c) => c.id), resultText: cumulative });
  };

  // Turning every change down is a decision too: it is recorded (the
  // rejected changes are remembered for the next suggestion), unlike Cancel,
  // which closes without deciding anything.
  const handleRejectAll = () => {
    if (!onApply) return;
    onApply({ acceptedIds: [], resultText: currentProfile ?? '' });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--aparture-space-3)' }}>
      <div
        style={{
          fontFamily: 'var(--aparture-font-sans)',
          fontSize: 'var(--aparture-text-xs)',
          color: 'var(--aparture-mute)',
        }}
      >
        Pick which suggested changes to apply. Each change is atomic. Unticked changes are saved as
        rejected and listed in the next suggestion request. Feedback behind them stays pending.
      </div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--aparture-space-2)',
          maxHeight: '40vh',
          overflowY: 'auto',
        }}
      >
        {safeChanges.map((c) => (
          <ChangeCard
            key={c.id}
            change={c}
            outdated={reasons.get(c.id)}
            checked={acceptedIds.has(c.id)}
            onToggle={() => toggle(c.id)}
          />
        ))}
        {safeNoteChanges.map((c) => (
          <NoteChangeCard
            key={c.id}
            change={c}
            before={notes.find((n) => n.id === c.noteId)?.text ?? null}
            outdated={reasons.get(c.id)}
            checked={acceptedIds.has(c.id)}
            onToggle={() => toggle(c.id)}
          />
        ))}
      </div>

      {safeChanges.length > 0 && (
        <div
          data-testid="cumulative-preview"
          style={{
            padding: 'var(--aparture-space-3) var(--aparture-space-4)',
            background: 'var(--aparture-bg)',
            border: '1px dashed var(--aparture-accent)',
            borderRadius: '4px',
            fontFamily: 'var(--aparture-font-serif)',
            fontSize: 'var(--aparture-text-sm)',
            color: 'var(--aparture-ink)',
            lineHeight: 1.6,
            whiteSpace: 'pre-wrap',
          }}
        >
          <div
            style={{
              fontFamily: 'var(--aparture-font-sans)',
              fontSize: '12px',
              fontWeight: 600,
              color: 'var(--aparture-mute)',
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              marginBottom: '6px',
            }}
          >
            Profile preview ({profileCount} of {safeChanges.length} changes)
          </div>
          <div>{cumulative}</div>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 'var(--aparture-space-3)',
        }}
      >
        <div
          style={{
            fontFamily: 'var(--aparture-font-sans)',
            fontSize: 'var(--aparture-text-xs)',
            color: 'var(--aparture-mute)',
          }}
        >
          <button
            type="button"
            onClick={selectAll}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--aparture-accent-text)',
              cursor: 'pointer',
              padding: 0,
              fontFamily: 'inherit',
              fontSize: 'inherit',
              textDecoration: 'underline',
            }}
          >
            Select all
          </button>
          {' \u00b7 '}
          <button
            type="button"
            onClick={selectNone}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--aparture-accent-text)',
              cursor: 'pointer',
              padding: 0,
              fontFamily: 'inherit',
              fontSize: 'inherit',
              textDecoration: 'underline',
            }}
          >
            Select none
          </button>
        </div>
        <div style={{ display: 'flex', gap: 'var(--aparture-space-2)' }}>
          {onCancel && (
            <Button variant="secondary" onClick={onCancel}>
              Cancel
            </Button>
          )}
          {count === 0 && allChanges.length > 0 && (
            <Button variant="secondary" onClick={handleRejectAll}>
              {total === 0
                ? 'Discard proposals'
                : `Reject all ${total} ${total === 1 ? 'change' : 'changes'}`}
            </Button>
          )}
          <Button variant="primary" onClick={handleApply} disabled={!canApply}>
            Apply {count} of {total} {count === 1 ? 'change' : 'changes'}
          </Button>
        </div>
      </div>
    </div>
  );
}
