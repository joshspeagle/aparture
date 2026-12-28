// The page: a login, then a sidebar beside one of three views.

import { useCallback, useState } from 'react';
import { useSession } from '../../hooks/useSession.js';
import { useTheme } from '../../hooks/useTheme.js';
import DailyView from '../daily/DailyView.jsx';
import ProfileView from '../profile/ProfileView.jsx';
import SettingsView from '../settings/SettingsView.jsx';
import Login from './Login.jsx';
import MobileTopBar from './MobileTopBar.jsx';
import Sidebar from './Sidebar.jsx';
import ViewErrorBoundary from './ViewErrorBoundary.jsx';

export default function App() {
  const { password, isReady, login, logout } = useSession();
  const themeState = useTheme();
  const [view, setView] = useState('daily');
  // The drawer of small screens. On larger ones its classes do nothing (shell.css).
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setIsMenuOpen(false), []);
  const openView = useCallback((next) => {
    setView(next);
    setIsMenuOpen(false);
  }, []);

  if (!isReady) return null;
  if (!password) return <Login login={login} />;
  return (
    <div className="shell">
      <MobileTopBar onMenuClick={() => setIsMenuOpen(true)} />
      {isMenuOpen && <div className="shell-scrim" onClick={closeMenu} aria-hidden="true" />}
      <Sidebar
        activeView={view}
        onSelectView={openView}
        mobileOpen={isMenuOpen}
        onMobileClose={closeMenu}
        themeState={themeState}
      />
      <main className="shell-main">
        <ViewErrorBoundary view={view}>
          {view === 'daily' && <DailyView onOpenView={openView} theme={themeState.resolvedTheme} />}
          {view === 'profile' && <ProfileView />}
          {view === 'settings' && <SettingsView onLogout={logout} />}
        </ViewErrorBoundary>
      </main>
    </div>
  );
}
