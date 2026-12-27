// Safe localStorage wrapper that catches quota errors and reports persistence status.

function isQuotaError(err) {
  if (!err) return false;
  // Name varies across browsers; numeric codes 22 / 1014 are the legacy forms.
  const name = err.name || '';
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err.code === 22 ||
    err.code === 1014
  );
}

// Saves a value in the browser. Returns true on success, false when the storage is
// full. Re-throws other errors, so that callers don't silently swallow them.
export function safeSetItem(key, value) {
  if (typeof window === 'undefined') return true;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch (err) {
    if (!isQuotaError(err)) throw err;
    return false;
  }
}
