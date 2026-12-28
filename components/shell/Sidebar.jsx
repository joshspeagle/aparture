// components/shell/Sidebar.jsx
// The left sidebar: logo, the three pages, and the theme.

import { useEffect, useRef } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme.js';
import Wordmark from './Wordmark.jsx';

const PAGES = [
  ['daily', 'Daily briefing'],
  ['profile', 'Profile'],
  ['settings', 'Settings'],
];

function NavEntry({ label, isActive, onClick }) {
  return (
    <button
      type="button"
      className="shell-nav-entry"
      aria-current={isActive ? 'page' : undefined}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

const themeButtonStyle = (pressed) => ({
  background: pressed ? 'var(--aparture-sidebar-active)' : 'transparent',
  color: pressed ? 'var(--aparture-ink)' : 'var(--aparture-mute)',
  border: 'none',
  cursor: 'pointer',
  minWidth: 'var(--aparture-target)',
  minHeight: 'var(--aparture-target)',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
});

function ThemeToggle({ themeState }) {
  const fallback = useTheme();
  const { resolvedTheme, setTheme } = themeState ?? fallback;
  const isLight = resolvedTheme === 'light';

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        border: '1px solid var(--aparture-hairline)',
        borderRadius: '4px',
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
        <Sun className="w-5 h-5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => setTheme('dark')}
        aria-label="Dark mode"
        aria-pressed={!isLight}
        style={themeButtonStyle(!isLight)}
      >
        <Moon className="w-5 h-5" aria-hidden="true" />
      </button>
    </div>
  );
}

export default function Sidebar({
  activeView,
  onSelectView,
  // Mobile off-canvas drawer state (< 768px). On desktop the modifier class
  // has no effect — shell.css only styles it inside the mobile media query.
  mobileOpen = false,
  onMobileClose,
  themeState,
}) {
  const navRef = useRef(null);

  // The open drawer takes the focus and gives it back when it closes.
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

      {PAGES.map(([view, label]) => (
        <NavEntry
          key={view}
          label={label}
          isActive={activeView === view}
          onClick={() => onSelectView(view)}
        />
      ))}

      {/* Spacer */}
      <div style={{ flex: 1 }} />

      {/* Footer */}
      <div
        style={{
          padding: 'var(--aparture-space-3)',
          borderTop: '1px solid var(--aparture-hairline)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
        }}
      >
        <ThemeToggle themeState={themeState} />
      </div>
    </nav>
  );
}
