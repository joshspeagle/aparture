import Button from '../ui/Button.jsx';
import { UNSAVED_PROFILE_NOTE } from '../profile/ProposalsCard.jsx';

export default function FeedbackHeader({
  newCount,
  totalCount,
  testCount = 0,
  onSuggestClick,
  profileDirty = false,
  lastFeedbackCutoff,
}) {
  const showSuffix = lastFeedbackCutoff != null && newCount > 0;
  const buttonLabel = showSuffix
    ? `Suggest improvements (${newCount} new) →`
    : 'Suggest improvements →';
  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 'var(--aparture-space-4)',
      }}
    >
      <div>
        <h2
          style={{
            fontFamily: 'var(--aparture-font-sans)',
            fontSize: 'var(--aparture-text-base)',
            fontWeight: 600,
            color: 'var(--aparture-ink)',
            margin: 0,
          }}
        >
          Feedback
        </h2>
        <p
          style={{
            fontSize: 'var(--aparture-text-xs)',
            color: 'var(--aparture-mute)',
            marginTop: '2px',
          }}
        >
          {newCount} not yet incorporated · {totalCount} total
          {testCount > 0 ? ` · ${testCount} from test runs` : ''}
          {profileDirty ? ` · ${UNSAVED_PROFILE_NOTE}` : ''}
        </p>
      </div>
      <Button variant="primary" onClick={onSuggestClick} disabled={profileDirty}>
        {buttonLabel}
      </Button>
    </header>
  );
}
