import { useState } from 'react';
import Button from '../ui/Button.jsx';
import Card from '../ui/Card.jsx';
import TextArea from '../ui/TextArea.jsx';
import MigrationNotice from './MigrationNotice.jsx';
import HistoryDropdown from './HistoryDropdown.jsx';
import ProfileSwitcher from './ProfileSwitcher.jsx';
import EditorialNotes from './EditorialNotes.jsx';
import { focusByArrowKey } from '../ui/arrowKeyFocus.js';
import { historyOf } from '../../lib/profile/history.js';

export default function YourProfile({
  profile,
  updateProfile,
  updateNotes,
  migrationNotice,
  dismissMigrationNotice,
  revertToRevision,
  clearHistory,
  newFeedback,
  onSuggestClick,
  draftContent,
  setDraftContent,
  disabled = false,
  // Named profiles (snapshots of the working slot; see hooks/useProfile.js)
  profiles,
  activeProfileName,
  saveAs,
  switchTo,
  deleteProfile,
  renameProfile,
}) {
  const [collapsed, setCollapsed] = useState(false);
  // 'profile' (the reader's own text) or 'notes' (editorial notes).
  const [tab, setTab] = useState('profile');
  const noteCount = profile?.notes?.length ?? 0;

  const currentContent = profile?.content ?? '';
  const currentDraft = draftContent ?? currentContent;
  const dirty = currentDraft !== currentContent;

  const handleSave = () => {
    if (!dirty) return;
    updateProfile(currentDraft);
  };

  const handleDiscard = () => {
    setDraftContent(currentContent);
  };

  const handleSuggest = () => {
    if (dirty) return;
    onSuggestClick?.();
  };

  // Break down new feedback by type for the suggest section
  const feedbackCounts = (newFeedback ?? []).reduce(
    (acc, e) => {
      if (e.type === 'star') acc.stars++;
      else if (e.type === 'dismiss') acc.dismisses++;
      else if (e.type === 'paper-comment' || e.type === 'general-comment') acc.comments++;
      else if (e.type === 'filter-override') acc.overrides++;
      else if (e.type === 'scoped-feedback') acc.scopedNotes++;
      else if (e.type === 'answer') acc.answers++;
      return acc;
    },
    { stars: 0, dismisses: 0, comments: 0, overrides: 0, scopedNotes: 0, answers: 0 }
  );
  const totalNew = (newFeedback ?? []).length;

  const dateStr = profile?.updatedAt ? new Date(profile.updatedAt).toLocaleDateString() : 'never';

  // Accepted vs rejected suggested changes (useProfile recordSuggestionOutcome).
  const suggestionStats = profile?.suggestionStats ?? {};
  const decidedSuggestions = (suggestionStats.accepted ?? 0) + (suggestionStats.rejected ?? 0);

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
      <MigrationNotice notice={migrationNotice} onDismiss={dismissMigrationNotice} />

      <header
        style={{
          display: 'flex',
          cursor: 'pointer',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 'var(--aparture-space-3)',
        }}
        onClick={() => setCollapsed((c) => !c)}
        role="button"
        tabIndex={0}
        aria-expanded={!collapsed}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setCollapsed((c) => !c);
          }
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--aparture-space-3)' }}>
          <h2
            style={{
              fontFamily: 'var(--aparture-font-sans)',
              fontSize: 'var(--aparture-text-base)',
              fontWeight: 600,
              color: 'var(--aparture-ink)',
              margin: 0,
            }}
          >
            Your Profile
          </h2>
          {dirty && (
            <span
              style={{
                fontSize: 'var(--aparture-text-xs)',
                color: 'var(--aparture-warning-text)',
              }}
              aria-label="unsaved changes"
            >
              ● Unsaved changes
            </span>
          )}
        </div>
        <span
          style={{ color: 'var(--aparture-mute)', fontSize: 'var(--aparture-text-sm)' }}
          aria-hidden
        >
          {collapsed ? '▸' : '▾'}
        </span>
      </header>

      {!collapsed && (
        <>
          {/* Named-profile switcher. Disabled while the draft is dirty so
              switching or snapshotting can't silently use stale committed
              content — save or discard first, same rule as Suggest. */}
          {profiles && Object.keys(profiles).length > 0 && (
            <ProfileSwitcher
              profiles={profiles}
              activeProfileName={activeProfileName}
              saveAs={saveAs}
              switchTo={switchTo}
              deleteProfile={deleteProfile}
              renameProfile={renameProfile}
              disabled={disabled || dirty}
            />
          )}

          {/* Updated timestamp */}
          <div
            style={{
              fontSize: 'var(--aparture-text-xs)',
              color: 'var(--aparture-mute)',
              marginBottom: 'var(--aparture-space-3)',
            }}
          >
            Updated {dateStr}
          </div>

          <div
            role="tablist"
            aria-label="Profile sections"
            onKeyDown={(e) => focusByArrowKey(e)?.click()}
            style={{
              display: 'flex',
              gap: 'var(--aparture-space-4)',
              borderBottom: '1px solid var(--aparture-hairline)',
              marginBottom: 'var(--aparture-space-4)',
            }}
          >
            {[
              ['profile', 'Research profile'],
              ['notes', `Editorial notes${noteCount ? ` (${noteCount})` : ''}`],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`profile-tab-${key}`}
                aria-selected={tab === key}
                tabIndex={tab === key ? 0 : -1}
                aria-controls={`profile-panel-${key}`}
                onClick={() => setTab(key)}
                className="touch-target"
                style={{
                  background: 'transparent',
                  border: 'none',
                  borderBottom: `2px solid ${tab === key ? 'var(--aparture-accent)' : 'transparent'}`,
                  padding: 'var(--aparture-space-2) 0',
                  marginBottom: '-1px',
                  fontFamily: 'var(--aparture-font-sans)',
                  fontSize: 'var(--aparture-text-sm)',
                  fontWeight: tab === key ? 600 : 400,
                  color: tab === key ? 'var(--aparture-ink)' : 'var(--aparture-mute)',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'profile' ? (
            <div role="tabpanel" id="profile-panel-profile" aria-labelledby="profile-tab-profile">
              <TextArea
                aria-label="Research profile"
                value={currentDraft}
                onChange={(e) => setDraftContent(e.target.value)}
                readOnly={disabled}
                rows={8}
                style={{ minHeight: '10rem' }}
                placeholder="Describe your research interests in prose. This profile drives every pipeline stage and the briefing synthesis."
              />

              {/* Save / Discard buttons */}
              <div
                style={{
                  marginTop: 'var(--aparture-space-3)',
                  display: 'flex',
                  gap: 'var(--aparture-space-2)',
                }}
              >
                <Button variant="primary" onClick={handleSave} disabled={disabled || !dirty}>
                  Save changes
                </Button>
                <Button variant="secondary" onClick={handleDiscard} disabled={disabled || !dirty}>
                  Discard
                </Button>
              </div>
            </div>
          ) : (
            <div role="tabpanel" id="profile-panel-notes" aria-labelledby="profile-tab-notes">
              <EditorialNotes
                notes={profile?.notes ?? []}
                onChange={(next, opts) => updateNotes?.(next, opts)}
                disabled={disabled}
              />
            </div>
          )}

          {/* Suggest improvements section */}
          <Card style={{ marginTop: 'var(--aparture-space-6)' }}>
            <h3
              style={{
                fontFamily: 'var(--aparture-font-sans)',
                fontSize: 'var(--aparture-text-sm)',
                fontWeight: 600,
                color: 'var(--aparture-ink)',
                margin: 0,
                marginBottom: 'var(--aparture-space-3)',
              }}
            >
              Suggest improvements
            </h3>

            {totalNew > 0 ? (
              <p
                style={{
                  fontFamily: 'var(--aparture-font-sans)',
                  fontSize: 'var(--aparture-text-xs)',
                  color: 'var(--aparture-ink)',
                  lineHeight: 1.6,
                  margin: 0,
                  marginBottom: 'var(--aparture-space-3)',
                }}
              >
                <span style={{ color: 'var(--aparture-accent-text)', fontWeight: 600 }}>
                  {totalNew} interaction{totalNew === 1 ? '' : 's'}
                </span>{' '}
                not yet incorporated into your profile
                {feedbackCounts.stars > 0 ||
                feedbackCounts.dismisses > 0 ||
                feedbackCounts.comments > 0 ||
                feedbackCounts.overrides > 0 ||
                feedbackCounts.scopedNotes > 0 ||
                feedbackCounts.answers > 0
                  ? ': '
                  : '.'}
                {[
                  feedbackCounts.stars > 0 &&
                    `${feedbackCounts.stars} star${feedbackCounts.stars === 1 ? '' : 's'}`,
                  feedbackCounts.dismisses > 0 &&
                    `${feedbackCounts.dismisses} dismiss${feedbackCounts.dismisses === 1 ? '' : 'es'}`,
                  feedbackCounts.comments > 0 &&
                    `${feedbackCounts.comments} comment${feedbackCounts.comments === 1 ? '' : 's'}`,
                  feedbackCounts.overrides > 0 &&
                    `${feedbackCounts.overrides} filter override${feedbackCounts.overrides === 1 ? '' : 's'}`,
                  feedbackCounts.scopedNotes > 0 &&
                    `${feedbackCounts.scopedNotes} run note${feedbackCounts.scopedNotes === 1 ? '' : 's'}`,
                  feedbackCounts.answers > 0 &&
                    `${feedbackCounts.answers} answer${feedbackCounts.answers === 1 ? '' : 's'}`,
                ]
                  .filter(Boolean)
                  .join(', ')}
                .
              </p>
            ) : (
              <p
                style={{
                  fontFamily: 'var(--aparture-font-sans)',
                  fontSize: 'var(--aparture-text-xs)',
                  color: 'var(--aparture-mute)',
                  lineHeight: 1.6,
                  margin: 0,
                  marginBottom: 'var(--aparture-space-3)',
                }}
              >
                No pending feedback. You can still request suggestions from written guidance.
              </p>
            )}

            <p
              style={{
                fontFamily: 'var(--aparture-font-sans)',
                fontSize: 'var(--aparture-text-xs)',
                color: 'var(--aparture-mute)',
                lineHeight: 1.6,
                margin: 0,
                marginBottom: 'var(--aparture-space-4)',
              }}
            >
              The briefing model will propose specific edits based on your feedback, your written
              guidance, or both.
              {dirty ? ' Save or discard your unsaved changes first.' : ''}
            </p>

            {decidedSuggestions > 0 && (
              <p
                data-testid="suggestion-acceptance"
                style={{
                  fontFamily: 'var(--aparture-font-sans)',
                  fontSize: 'var(--aparture-text-xs)',
                  color: 'var(--aparture-mute)',
                  lineHeight: 1.6,
                  margin: 0,
                  marginBottom: 'var(--aparture-space-4)',
                }}
              >
                Suggested changes so far: {suggestionStats.accepted ?? 0} accepted,{' '}
                {suggestionStats.rejected ?? 0} rejected (
                {Math.round(((suggestionStats.accepted ?? 0) / decidedSuggestions) * 100)}%
                accepted).
              </p>
            )}

            <Button variant="primary" onClick={handleSuggest} disabled={disabled || dirty}>
              Suggest improvements →
            </Button>
          </Card>

          <HistoryDropdown
            revisions={historyOf(profile?.revisions, activeProfileName, profiles)}
            activeProfileName={activeProfileName}
            currentContent={profile?.content ?? ''}
            currentNotes={profile?.notes ?? []}
            onRevert={revertToRevision}
            revertDisabled={dirty}
            onClearHistory={clearHistory}
          />
        </>
      )}
    </section>
  );
}
