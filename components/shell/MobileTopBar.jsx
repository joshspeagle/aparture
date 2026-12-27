// components/shell/MobileTopBar.jsx
// Slim top bar shown only under 768px (shell.css hides it on desktop):
// hamburger button that opens the off-canvas sidebar drawer + brand
// wordmark. Rendered unconditionally — visibility is pure CSS, so the
// desktop layout stays pixel-identical and jsdom tests need no
// matchMedia mocks.

import { Menu } from 'lucide-react';
import Wordmark from './Wordmark.jsx';

/**
 * Mobile header bar (under 768px) with the drawer menu button and wordmark.
 *
 * @param {object} props
 * @param {() => void} props.onMenuClick
 */
export default function MobileTopBar({ onMenuClick }) {
  return (
    <div className="shell-topbar">
      <button
        type="button"
        className="shell-menu-button"
        aria-label="Open menu"
        onClick={(e) => {
          // Safari does not focus a clicked button, and the drawer returns the
          // focus to the element that had it.
          e.currentTarget.focus();
          onMenuClick();
        }}
      >
        <Menu className="w-5 h-5" />
      </button>
      <Wordmark height={38} />
    </div>
  );
}
