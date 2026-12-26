const STEPS = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

/**
 * onKeyDown for a radio group or a row of tabs that is one tab stop. An arrow
 * key focuses the neighbouring option, wraps at the ends, and returns it, so
 * that a group whose arrows also select can click it.
 */
export function focusByArrowKey(e) {
  const step = STEPS[e.key];
  // Alt+Left is the browser's Back.
  if (!step || e.altKey || e.ctrlKey || e.metaKey) return undefined;
  const role = e.target.getAttribute('role');
  // A row of tabs leaves Up and Down to the page's scrolling.
  if (role === 'tab' && /Up|Down/.test(e.key)) return undefined;
  e.preventDefault();
  const options = [...e.currentTarget.querySelectorAll(`[role="${role}"]`)];
  const next = options.indexOf(e.target) + step;
  const option = options[(next + options.length) % options.length];
  option.focus();
  return option;
}
