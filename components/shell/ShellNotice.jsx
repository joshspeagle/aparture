import Button from '../ui/Button.jsx';

const BORDER = { info: '#3b82f6', danger: '#ef4444' };

// One line above the page, whichever page is open, with one action.
export default function ShellNotice({ tone = 'info', actionLabel, onAction, disabled, children }) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 'var(--aparture-space-3)',
        margin: 'var(--aparture-space-4)',
        padding: 'var(--aparture-space-3) var(--aparture-space-4)',
        background: 'var(--aparture-surface)',
        border: '1px solid var(--aparture-hairline)',
        borderLeft: `3px solid ${BORDER[tone]}`,
        borderRadius: '4px',
        fontFamily: 'var(--aparture-font-sans)',
        fontSize: 'var(--aparture-text-sm)',
        color: 'var(--aparture-ink)',
      }}
    >
      <div style={{ flex: '1 1 20rem' }}>{children}</div>
      <Button onClick={onAction} disabled={disabled}>
        {actionLabel}
      </Button>
    </div>
  );
}
