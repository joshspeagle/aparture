import { useMemo, useState } from 'react';
import Button from '../ui/Button.jsx';
import { applyProposalEdit } from '../../lib/briefing/v2/validate.js';
import { NOTE_SCOPE_INFO } from '../../lib/profile/editorialNotes.js';

/**
 * Apply a single edit to text. Defensive: silently returns the original
 * text if the anchor is not found (the API-side validator should prevent this).
 *
 * @param {string} text
 * @param {{type: 'replace'|'insert'|'delete', anchor: string, content?: string}} edit
 * @returns {string}
 */
export function applyEdit(text, edit) {
  if (!edit || typeof edit.anchor !== 'string' || edit.anchor === '') return text;
  return applyProposalEdit(text, edit) ?? text;
}

/**
 * Apply every change whose id is in acceptedIds to baseText. Non-overlap
 * is required (enforced server-side) so order of application doesn't
 * change the result.
 *
 * @param {string} baseText
 * @param {Array<{id: string, edit: object}>} changes
 * @param {Set<string>} acceptedIds
 * @returns {string}
 */
export function applyAll(baseText, changes, acceptedIds) {
  let text = baseText;
  for (const change of changes) {
    if (acceptedIds.has(change.id)) {
      text = applyEdit(text, change.edit);
    }
  }
  return text;
}

/**
 * Why a proposal can no longer be applied, or null when it can. Proposals are
 * kept until the reader decides, and the profile can change before that.
 */
export function outdatedReason(change, currentProfile, notes) {
  if (change.note) {
    return change.note.action === 'add' || notes.some((n) => n.id === change.noteId)
      ? null
      : 'This change cannot be applied because the note no longer exists.';
  }
  return applyProposalEdit(currentProfile ?? '', change.edit) === null
    ? 'This change cannot be applied because the text it refers to is no longer in your profile.'
    : null;
}

function OutdatedNote({ children }) {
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
        {outdated && <OutdatedNote>{outdated}</OutdatedNote>}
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
  const { action, scope, text } = change.note ?? {};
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
        {outdated && <OutdatedNote>{outdated}</OutdatedNote>}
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
  const reasons = new Map(allChanges.map((c) => [c.id, outdatedReason(c, currentProfile, notes)]));
  const applicable = allChanges.filter((c) => !reasons.get(c.id));
  const [acceptedIds, setAcceptedIds] = useState(() => new Set(applicable.map((c) => c.id)));

  const cumulative = useMemo(
    () => applyAll(currentProfile ?? '', safeChanges, acceptedIds),
    [currentProfile, safeChanges, acceptedIds]
  );

  const toggle = (id) => {
    setAcceptedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => setAcceptedIds(new Set(applicable.map((c) => c.id)));
  const selectNone = () => setAcceptedIds(new Set());

  const count = acceptedIds.size;
  const total = applicable.length;
  const profileCount = safeChanges.filter((c) => acceptedIds.has(c.id)).length;
  const canApply = count > 0;

  const handleApply = () => {
    if (!onApply) return;
    const orderedIds = applicable.filter((c) => acceptedIds.has(c.id)).map((c) => c.id);
    onApply({ acceptedIds: orderedIds, resultText: cumulative });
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
              color: 'var(--aparture-accent)',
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
              color: 'var(--aparture-accent)',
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
