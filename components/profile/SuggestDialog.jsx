import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { applyCap } from '../../lib/profile/feedbackCap.js';
import {
  rejectedSuggestionPromptItems,
  resolveSuggestionOutcome,
} from '../../lib/profile/suggestOutcome.js';
import { iconFor } from '../feedback/eventMeta.js';
import Button from '../ui/Button.jsx';
import TextArea from '../ui/TextArea.jsx';
import DiffPreview, { outdatedReasons } from './DiffPreview.jsx';
import { applyNoteChanges } from '../../lib/profile/editorialNotes.js';
import { hasProposals, requestSuggestion } from '../../lib/profile/requestSuggestion.js';

// Above the mobile top bar (30), drawer scrim (40) and drawer (50).
const LAYER = 60;

// Pre-filled into the guidance field when the dialog opens with no feedback.
// Editable — users can trim, replace, or augment before generating. Targets
// the four dimensions that most hurt downstream pipeline stages: vague
// vocabulary, implicit scope, flat priority, methodology/application
// orientation.
const DEFAULT_CLARITY_GUIDANCE =
  'Sharpen the clarity and specificity of my profile. Look for vague terms that could be replaced with concrete methods or subfields, implicit scope boundaries that should be made explicit (what’s in vs. out of scope), priority signals that aren’t yet legible (primary vs. secondary interests), and places where methodology vs. application orientation is ambiguous.';

function scopeKindLabel(scope) {
  if (scope?.kind === 'bucket') return `${scope.bucket} bucket`;
  if (scope?.kind === 'score-review') return 'Score-review note';
  return 'Run note';
}

function makeLabel(event) {
  if (event.type === 'general-comment') return event.text;
  if (event.type === 'answer') return `${event.question} \u2192 ${event.answer}`;
  if (event.type === 'scoped-feedback') {
    const excerpt = event.text.length > 60 ? event.text.slice(0, 60) + '\u2026' : event.text;
    return `${scopeKindLabel(event.scope)}: ${excerpt}`;
  }
  return `${event.arxivId ?? ''}${event.paperTitle ? ` \u00b7 ${event.paperTitle}` : ''}`;
}

function FeedbackRow({ event, checked, onToggle }) {
  const icon = iconFor(event.type);
  const dateStr = new Date(event.timestamp).toLocaleDateString();
  const label = makeLabel(event);
  return (
    <label
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: '8px',
        padding: '4px 8px',
        borderRadius: '4px',
        cursor: 'pointer',
        transition: 'background 100ms ease',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = 'var(--aparture-hover)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = 'transparent';
      }}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        style={{ marginTop: '4px', accentColor: 'var(--aparture-accent)' }}
      />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            fontFamily: 'var(--aparture-font-sans)',
            fontSize: 'var(--aparture-text-xs)',
            color: 'var(--aparture-ink)',
          }}
        >
          <span>{icon}</span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {label}
          </span>
        </div>
        <div
          style={{
            fontFamily: 'var(--aparture-font-sans)',
            fontSize: '12px',
            color: 'var(--aparture-mute)',
          }}
        >
          {dateStr}
        </div>
      </div>
    </label>
  );
}

export default function SuggestDialog({
  isOpen,
  onClose,
  profile,
  // The reader's editorial notes; the model may propose to add, revise or
  // retire them alongside profile edits.
  notes = [],
  newFeedback,
  briefingHistory,
  loadBriefing,
  cap,
  briefingModel,
  provider,
  password,
  onAccept,
  // Changes the user rejected in earlier rounds (profile.rejectedSuggestions,
  // newest first). The most recent few are sent so the model is told not to
  // propose them again.
  rejectedSuggestions = [],
  // Proposals that wait for a decision ({response, sentEvents}): the dialog
  // opens at the review step with them instead of asking the model again.
  preset = null,
  // Called with {response, sentEvents} when a request returns
  // proposals, so that closing the dialog keeps them.
  onProposals,
}) {
  const feedbackSignature = useMemo(() => newFeedback.map((e) => e.id).join('|'), [newFeedback]);
  const rejectedItems = useMemo(
    () => rejectedSuggestionPromptItems(rejectedSuggestions),
    [rejectedSuggestions]
  );
  const [lastSignature, setLastSignature] = useState(feedbackSignature);
  const [selectedIds, setSelectedIds] = useState(() => new Set(newFeedback.map((e) => e.id)));
  const [guidance, setGuidance] = useState(() =>
    newFeedback.length === 0 ? DEFAULT_CLARITY_GUIDANCE : ''
  );
  const [state, setState] = useState('selection');
  const [response, setResponse] = useState(null);
  const [error, setError] = useState(null);
  // The feedback events actually POSTed for the current result (selected,
  // then comment-capped). Attribution on Apply is computed over these only:
  // an unticked or cap-trimmed event was never seen, so it stays pending.
  const [sentEvents, setSentEvents] = useState([]);

  if (feedbackSignature !== lastSignature) {
    setLastSignature(feedbackSignature);
    setSelectedIds(new Set(newFeedback.map((e) => e.id)));
    setGuidance(newFeedback.length === 0 ? DEFAULT_CLARITY_GUIDANCE : '');
    setState('selection');
    setResponse(null);
    setError(null);
  }

  // The dialog is always mounted at the app root, so internal state survives
  // close/reopen. Reset the request-cycle state (but not the user's selection
  // / guidance) whenever the dialog transitions to open, so a stale result or
  // error from a previous session never flashes on reopen.
  //
  // Deliberate render-phase adjustment (not an effect): the `isOpen !==
  // wasOpen` guard makes it loop-safe, React re-renders synchronously before
  // paint, and an effect-based reset would flash the stale content for a
  // frame. See react.dev "storing information from previous renders".
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      if (preset?.response) {
        setState('result');
        setResponse(preset.response);
        setSentEvents(preset.sentEvents ?? []);
      } else {
        setState('selection');
        setResponse(null);
      }
      setError(null);
    }
  }

  // Abort any in-flight suggest-profile fetch when the dialog closes (or the
  // component unmounts) — cancelling during loading previously let the fetch
  // resolve in the background and surface its result/error on reopen.
  const abortRef = useRef(null);
  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
      abortRef.current = null;
    }
  }, [isOpen]);
  useEffect(
    () => () => {
      abortRef.current?.abort();
      abortRef.current = null;
    },
    []
  );

  const droppedCount = useMemo(() => applyCap(newFeedback, cap).dropped.length, [newFeedback, cap]);

  const toggle = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const hasFeedback = newFeedback.length > 0;
  const hasSelection = selectedIds.size > 0;
  const hasGuidance = guidance.trim().length > 0;
  // Generate is allowed when there's *some* input for the LLM: either
  // selected feedback events to react to, or free-form guidance describing
  // the revision. Both empty = no signal, keep disabled.
  const canGenerate = (hasFeedback && hasSelection) || hasGuidance;

  async function handleGenerate() {
    setError(null);
    setState('loading');
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const selectedEvents = newFeedback.filter((e) => selectedIds.has(e.id));
      // The comment cap inside requestSuggestion is the same one that drives
      // the "N older feedback events will not be included" notice, so what is sent
      // matches what the user is told.
      const { response: data, sentEvents: sent } = await requestSuggestion({
        profile,
        notes,
        events: selectedEvents,
        cap,
        rejectedSuggestions,
        briefingHistory,
        loadBriefing,
        guidance,
        briefingModel,
        provider,
        password,
        signal: controller.signal,
      });
      setSentEvents(sent);
      setResponse(data);
      setState('result');
      if (hasProposals(data)) {
        onProposals?.({ response: data, sentEvents: sent });
      }
    } catch (e) {
      // Swallow aborts (user closed the dialog mid-request) — the open
      // transition resets state, so surfacing them as errors would only
      // leave a stale banner for the next session.
      if (e.name === 'AbortError') return;
      setError(e.message);
      setState('selection');
    }
  }

  const resultStats = useMemo(() => {
    if (state !== 'result' || !response) return null;
    const selectedEvents = newFeedback.filter((e) => selectedIds.has(e.id));
    return applyCap(selectedEvents, cap).stats;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, response]);

  // Both exits hand App one outcome object (see useProfile
  // recordSuggestionOutcome). There is no feedback cutoff any more: only the
  // events behind an ACCEPTED change are marked incorporated
  // (resolveSuggestionOutcome). Unticked events, events behind rejected
  // changes, and everything after a "no change" result stay pending.
  function handleApply({ acceptedIds, resultText }) {
    const appliedAt = Date.now();
    const changes = [...response.changes, ...(response.noteChanges ?? [])];
    const { accepted, rejected, incorporatedEventIds } = resolveSuggestionOutcome({
      sentEvents,
      changes,
      acceptedIds,
    });
    // An outdated change was never offered, so it is not a rejection to remember.
    const outdated = outdatedReasons(changes, new Set(acceptedIds), profile, notes);
    const declined = rejected.filter((c) => !outdated.get(c.id));
    const acceptedNotes = accepted.filter((c) => c.note).map((c) => c.source);
    onAccept({
      kind: accepted.length > 0 ? 'applied' : 'rejected',
      content: accepted.length > 0 ? resultText : profile,
      ...(acceptedNotes.length > 0
        ? { notes: applyNoteChanges(notes, acceptedNotes, appliedAt) }
        : {}),
      rationale: accepted.map((c) => `• ${c.rationale}`).join('\n'),
      accepted,
      rejected: declined,
      incorporatedEventIds,
      appliedAt,
    });
    onClose();
  }

  function handleNoChangeDismiss() {
    onAccept({
      kind: 'no-change',
      noChangeReason: response.noChangeReason ?? '',
      accepted: [],
      rejected: [],
      incorporatedEventIds: [],
      appliedAt: Date.now(),
    });
    onClose();
  }

  const resultMode =
    state === 'result' && response ? (hasProposals(response) ? 'changes' : 'no-change') : null;

  const overlayStyle = {
    position: 'fixed',
    inset: 0,
    background: 'rgba(0,0,0,0.5)',
    zIndex: LAYER,
  };

  const contentStyle = {
    position: 'fixed',
    left: '50%',
    top: '50%',
    maxHeight: '85vh',
    width: '90vw',
    maxWidth: '48rem',
    transform: 'translate(-50%, -50%)',
    overflow: 'hidden',
    borderRadius: '4px',
    background: 'var(--aparture-surface)',
    border: '1px solid var(--aparture-hairline)',
    boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)',
    display: 'flex',
    flexDirection: 'column',
    zIndex: LAYER,
  };

  return (
    <Dialog.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay style={overlayStyle} />
        <Dialog.Content style={contentStyle}>
          <div
            style={{
              padding: '20px',
              borderBottom: '1px solid var(--aparture-hairline)',
            }}
          >
            <Dialog.Title
              style={{
                fontFamily: 'var(--aparture-font-sans)',
                fontSize: 'var(--aparture-text-lg)',
                fontWeight: 600,
                color: 'var(--aparture-ink)',
              }}
            >
              Suggest profile improvements
            </Dialog.Title>
            <Dialog.Description
              style={{
                marginTop: '4px',
                fontFamily: 'var(--aparture-font-sans)',
                fontSize: 'var(--aparture-text-xs)',
                color: 'var(--aparture-mute)',
              }}
            >
              Choose which feedback informs this suggestion. All pending events are included by
              default. Unchecked events stay pending for a later suggestion.
            </Dialog.Description>
          </div>

          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--aparture-space-3)',
            }}
          >
            {state === 'selection' && (
              <>
                {error && (
                  <div
                    style={{
                      borderRadius: '4px',
                      border: '1px solid rgba(239,68,68,0.3)',
                      background: 'rgba(239,68,68,0.08)',
                      padding: '8px 12px',
                      fontFamily: 'var(--aparture-font-sans)',
                      fontSize: 'var(--aparture-text-xs)',
                      color: 'var(--aparture-danger-text)',
                    }}
                  >
                    Suggestion failed: {error}. Retry?
                  </div>
                )}
                {droppedCount > 0 && (
                  <div
                    style={{
                      borderRadius: '4px',
                      border: '1px solid rgba(245,158,11,0.3)',
                      background: 'rgba(245,158,11,0.08)',
                      padding: '8px 12px',
                      fontFamily: 'var(--aparture-font-sans)',
                      fontSize: 'var(--aparture-text-xs)',
                      color: 'var(--aparture-warning-text)',
                    }}
                  >
                    {droppedCount} older feedback events will not be included in this suggestion. To
                    choose which events are included, untick some of them below.
                  </div>
                )}

                {hasFeedback ? (
                  <div
                    style={{
                      maxHeight: '40vh',
                      overflowY: 'auto',
                      borderRadius: '4px',
                      border: '1px solid var(--aparture-hairline)',
                      background: 'var(--aparture-bg)',
                      padding: '8px',
                    }}
                  >
                    {newFeedback.map((e) => (
                      <FeedbackRow
                        key={e.id}
                        event={e}
                        checked={selectedIds.has(e.id)}
                        onToggle={() => toggle(e.id)}
                      />
                    ))}
                  </div>
                ) : (
                  <p
                    style={{
                      fontFamily: 'var(--aparture-font-sans)',
                      fontSize: 'var(--aparture-text-sm)',
                      color: 'var(--aparture-mute)',
                      margin: 0,
                    }}
                  >
                    You have no recent feedback. Describe below what you&apos;d like changed, and
                    the model will revise your profile from your guidance alone.
                  </p>
                )}

                {rejectedItems.length > 0 && (
                  <p
                    data-testid="rejected-suggestions-note"
                    style={{
                      fontFamily: 'var(--aparture-font-sans)',
                      fontSize: 'var(--aparture-text-xs)',
                      color: 'var(--aparture-mute)',
                      margin: 0,
                    }}
                  >
                    {rejectedItems.length < rejectedSuggestions.length
                      ? `The ${rejectedItems.length} most recent changes you rejected are sent with this request, marked as rejected.`
                      : `${rejectedItems.length} change${rejectedItems.length === 1 ? '' : 's'} you rejected earlier ${rejectedItems.length === 1 ? 'is' : 'are'} sent with this request, marked as rejected.`}
                  </p>
                )}

                <div style={{ marginTop: 'var(--aparture-space-4)' }}>
                  <label
                    htmlFor="suggest-guidance"
                    style={{
                      display: 'block',
                      fontFamily: 'var(--aparture-font-sans)',
                      fontSize: 'var(--aparture-text-sm)',
                      fontWeight: 600,
                      color: 'var(--aparture-ink)',
                      marginBottom: '4px',
                    }}
                  >
                    Guidance for this suggestion{' '}
                    <span
                      style={{
                        fontWeight: 400,
                        color: 'var(--aparture-mute)',
                      }}
                    >
                      {hasFeedback ? '(optional)' : '(required without feedback)'}
                    </span>
                  </label>
                  <TextArea
                    aria-label="Guidance for this suggestion"
                    id="suggest-guidance"
                    rows={3}
                    value={guidance}
                    onChange={(e) => setGuidance(e.target.value)}
                    placeholder='e.g. "focus on narrowing my interests to galactic dynamics" or "keep the NLP language, drop vision-only work"'
                  />
                  <p
                    style={{
                      margin: '4px 0 0 0',
                      fontFamily: 'var(--aparture-font-sans)',
                      fontSize: 'var(--aparture-text-xs)',
                      color: 'var(--aparture-mute)',
                      lineHeight: 1.5,
                    }}
                  >
                    A short, direct note about how you want the profile to change. It applies to
                    this suggestion alone and is not stored as feedback.
                  </p>
                </div>
              </>
            )}

            {state === 'loading' && (
              <div
                style={{
                  padding: 'var(--aparture-space-16) 0',
                  textAlign: 'center',
                }}
              >
                <div
                  style={{
                    fontFamily: 'var(--aparture-font-sans)',
                    fontSize: 'var(--aparture-text-sm)',
                    color: 'var(--aparture-mute)',
                  }}
                >
                  Asking {briefingModel}...
                </div>
                <div
                  style={{
                    marginTop: '8px',
                    fontFamily: 'var(--aparture-font-sans)',
                    fontSize: 'var(--aparture-text-xs)',
                    color: 'var(--aparture-mute)',
                  }}
                >
                  This typically takes 15-45 seconds depending on the model.
                </div>
              </div>
            )}

            {resultMode === 'changes' && (
              <div
                style={{ display: 'flex', flexDirection: 'column', gap: 'var(--aparture-space-3)' }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <h3
                    style={{
                      fontFamily: 'var(--aparture-font-sans)',
                      fontSize: 'var(--aparture-text-sm)',
                      fontWeight: 500,
                      color: 'var(--aparture-ink)',
                    }}
                  >
                    Proposed changes ({response.changes.length + response.noteChanges.length})
                  </h3>
                  <div
                    style={{
                      fontFamily: 'var(--aparture-font-sans)',
                      fontSize: 'var(--aparture-text-xs)',
                      color: 'var(--aparture-mute)',
                    }}
                  >
                    via {briefingModel}
                  </div>
                </div>
                <DiffPreview
                  currentProfile={profile}
                  changes={response.changes}
                  noteChanges={response.noteChanges}
                  notes={notes}
                  onApply={handleApply}
                  onCancel={onClose}
                />
              </div>
            )}

            {resultMode === 'no-change' && (
              <div
                style={{
                  padding: 'var(--aparture-space-8) 0',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 'var(--aparture-space-3)',
                }}
              >
                <div
                  style={{
                    fontFamily: 'var(--aparture-font-sans)',
                    fontSize: 'var(--aparture-text-lg)',
                    color: 'var(--aparture-ink)',
                  }}
                >
                  No profile changes suggested
                </div>
                {response.noChangeReason && (
                  <div
                    style={{
                      margin: '0 auto',
                      maxWidth: '32rem',
                      fontFamily: 'var(--aparture-font-sans)',
                      fontSize: 'var(--aparture-text-sm)',
                      color: 'var(--aparture-mute)',
                      fontStyle: 'italic',
                    }}
                  >
                    &ldquo;{response.noChangeReason}&rdquo;
                  </div>
                )}
                {resultStats && (
                  <div
                    style={{
                      fontFamily: 'var(--aparture-font-sans)',
                      fontSize: 'var(--aparture-text-xs)',
                      color: 'var(--aparture-mute)',
                    }}
                  >
                    Based on {resultStats.starCount} stars, {resultStats.dismissCount} dismisses,{' '}
                    {resultStats.paperCommentKept} of {resultStats.paperCommentTotal} paper
                    comments, {resultStats.generalCommentKept} of {resultStats.generalCommentTotal}{' '}
                    general comments
                    {resultStats.scopedFeedback > 0
                      ? `, ${resultStats.scopedFeedback} notes on runs`
                      : ''}
                    {resultStats.filterOverride > 0
                      ? `, ${resultStats.filterOverride} filter overrides`
                      : ''}
                    . The model found no gaps in your profile.
                  </div>
                )}
              </div>
            )}
          </div>

          <div
            style={{
              padding: '20px',
              borderTop: '1px solid var(--aparture-hairline)',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '8px',
            }}
          >
            {state === 'selection' && (
              <>
                <Button variant="secondary" onClick={onClose}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={handleGenerate} disabled={!canGenerate}>
                  Generate suggestion
                </Button>
              </>
            )}

            {state === 'loading' && (
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
            )}

            {resultMode === 'changes' && (
              <>
                <span
                  style={{
                    flex: 1,
                    fontFamily: 'var(--aparture-font-sans)',
                    fontSize: 'var(--aparture-text-xs)',
                    color: 'var(--aparture-mute)',
                  }}
                >
                  Closing this dialog keeps these proposals for later. A new suggestion that
                  proposes changes replaces them.
                </span>
                <Button variant="secondary" onClick={() => setState('selection')}>
                  New suggestion
                </Button>
              </>
            )}

            {resultMode === 'no-change' && (
              <Button variant="primary" onClick={handleNoChangeDismiss}>
                Dismiss
              </Button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
