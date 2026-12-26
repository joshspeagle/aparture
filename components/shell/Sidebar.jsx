// components/shell/Sidebar.jsx
// Full left sidebar: logo, + New Briefing, briefing list, config entries, theme toggle.

import { useEffect, useRef } from 'react';
import { useTheme } from '../../hooks/useTheme.js';
import Button from '../ui/Button.jsx';
import SidebarBriefingList from './SidebarBriefingList.jsx';
import Wordmark from './Wordmark.jsx';

const sectionLabel = {
  fontFamily: 'var(--aparture-font-sans)',
  fontSize: '12px',
  fontWeight: 600,
  letterSpacing: '0.06em',
  textTransform: 'uppercase',
  color: 'var(--aparture-mute)',
  padding: '0 var(--aparture-space-3)',
  marginBottom: 'var(--aparture-space-1)',
};

function NavEntry({ label, isActive, onClick }) {
  return (
    <div
      style={{
        padding: '6px 10px',
        borderRadius: '4px',
        cursor: 'pointer',
        fontFamily: 'var(--aparture-font-sans)',
        fontSize: 'var(--aparture-text-sm)',
        color: 'var(--aparture-ink)',
        background: isActive ? 'var(--aparture-sidebar-active)' : 'transparent',
        transition: 'background 100ms ease',
        margin: '0 var(--aparture-space-2)',
      }}
      onClick={onClick}
      onMouseEnter={(e) => {
        if (!isActive) {
          e.currentTarget.style.background = 'var(--aparture-hover)';
        }
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = isActive
          ? 'var(--aparture-sidebar-active)'
          : 'transparent';
      }}
      role="button"
      aria-current={isActive ? 'page' : undefined}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
    >
      {label}
    </div>
  );
}

const themeButtonStyle = (pressed) => ({
  background: pressed ? 'var(--aparture-sidebar-active)' : 'transparent',
  color: pressed ? 'var(--aparture-ink)' : 'var(--aparture-mute)',
  border: 'none',
  cursor: 'pointer',
  padding: '3px 8px',
  fontSize: '14px',
  lineHeight: 1,
});

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const isLight = resolvedTheme === 'light';

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        border: '1px solid var(--aparture-hairline)',
        borderRadius: '12px',
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        onClick={() => setTheme('light')}
        aria-label="Light mode"
        aria-pressed={isLight}
        style={themeButtonStyle(isLight)}
      >
        {'\u2600'}
      </button>
      <button
        type="button"
        onClick={() => setTheme('dark')}
        aria-label="Dark mode"
        aria-pressed={!isLight}
        style={themeButtonStyle(!isLight)}
      >
        {'\u263e'}
      </button>
    </div>
  );
}

export default function Sidebar({
  briefingHistory,
  feedbackEvents,
  activeView,
  onSelectView,
  onNewBriefing,
  newBriefingDisabled = false,
  feedbackCount,
  onDeleteBriefing,
  onToggleArchive,
  // Mobile off-canvas drawer state (< 768px). On desktop the modifier class
  // has no effect — shell.css only styles it inside the mobile media query.
  mobileOpen = false,
  onMobileClose,
}) {
  const navRef = useRef(null);

  // The open drawer takes the focus and gives it back when it closes. The
  // focus goes to the drawer itself, because its first button starts a run.
  useEffect(() => {
    if (!mobileOpen) return undefined;
    const opener = document.activeElement;
    navRef.current.focus();
    return () => opener?.focus();
  }, [mobileOpen]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const closeOnEscape = (e) => {
      if (e.key === 'Escape') onMobileClose?.();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [mobileOpen, onMobileClose]);

  return (
    <nav
      ref={navRef}
      aria-label="Main"
      tabIndex={mobileOpen ? -1 : undefined}
      className={mobileOpen ? 'shell-sidebar shell-sidebar--open' : 'shell-sidebar'}
    >
      {/* Logo */}
      <div
        style={{
          padding: 'var(--aparture-space-4) var(--aparture-space-3)',
          paddingBottom: 'var(--aparture-space-3)',
        }}
      >
        <Wordmark height={50} />
      </div>

      {/* + New Briefing button */}
      <div
        style={{
          padding: '0 var(--aparture-space-3)',
          marginBottom: 'var(--aparture-space-4)',
        }}
      >
        <Button
          variant="primary"
          onClick={onNewBriefing}
          disabled={newBriefingDisabled}
          style={{ width: '100%' }}
        >
          + New Briefing
        </Button>
      </div>

      {/* BRIEFINGS section */}
      <div style={{ ...sectionLabel, marginBottom: 'var(--aparture-space-2)' }}>Briefings</div>

      <SidebarBriefingList
        briefingHistory={briefingHistory}
        feedbackEvents={feedbackEvents}
        activeView={activeView}
        onSelectView={onSelectView}
        onDeleteBriefing={onDeleteBriefing}
        onToggleArchive={onToggleArchive}
      />

      {/* Separator */}
      <div
        style={{
          borderTop: '1px solid var(--aparture-hairline)',
          margin: 'var(--aparture-space-3) var(--aparture-space-3)',
        }}
      />

      <NavEntry
        label="Daily briefing"
        isActive={activeView === 'daily'}
        onClick={() => onSelectView('daily')}
      />

      {/* CONFIGURATION section */}
      <div style={{ ...sectionLabel, marginBottom: 'var(--aparture-space-1)' }}>Configuration</div>

      <NavEntry
        label="Profile"
        isActive={activeView === 'profile'}
        onClick={() => onSelectView('profile')}
      />
      <NavEntry
        label="Settings"
        isActive={activeView === 'settings'}
        onClick={() => onSelectView('settings')}
      />
      <NavEntry
        label="Pipeline"
        isActive={activeView === 'pipeline'}
        onClick={() => onSelectView('pipeline')}
      />

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Footer */}
      <div
        style={{
          padding: 'var(--aparture-space-3)',
          borderTop: '1px solid var(--aparture-hairline)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <span
          style={{
            fontFamily: 'var(--aparture-font-sans)',
            fontSize: 'var(--aparture-text-xs)',
            color: 'var(--aparture-mute)',
          }}
        >
          {feedbackCount != null && feedbackCount > 0 ? `${feedbackCount} feedback` : ''}
        </span>
        <ThemeToggle />
      </div>
    </nav>
  );
}
