import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { safeSetItem } from '../../../lib/persistence/safeStorage.js';

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('safeSetItem', () => {
  it('returns true on successful write', () => {
    expect(safeSetItem('k', 'v')).toBe(true);
    expect(window.localStorage.getItem('k')).toBe('v');
  });

  // The error's name varies across browsers, and old ones send only a code.
  it.each([
    ['QuotaExceededError', new DOMException('quota', 'QuotaExceededError')],
    [
      'NS_ERROR_DOM_QUOTA_REACHED',
      Object.assign(new Error('quota'), { name: 'NS_ERROR_DOM_QUOTA_REACHED' }),
    ],
    ['code 22', { code: 22 }],
    ['code 1014', { code: 1014 }],
  ])('returns false on a full storage without throwing: %s', (_, err) => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw err;
    });
    expect(safeSetItem('k', 'v')).toBe(false);
  });

  it('rethrows non-quota errors', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('other');
    });
    expect(() => safeSetItem('k', 'v')).toThrow('other');
  });
});
