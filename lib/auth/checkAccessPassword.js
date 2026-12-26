import { createHash, timingSafeEqual } from 'crypto';
import { performance } from 'perf_hooks';

// Validates a request password against ACCESS_PASSWORD.
//
// Fails closed: when ACCESS_PASSWORD is unset or empty, NO password is
// accepted. Without this guard, a route comparing `password !==
// process.env.ACCESS_PASSWORD` on a misconfigured deployment authorizes
// credential-less requests (`undefined !== undefined` is false).
//
// Timing-safe: a plain `===` short-circuits at the first differing
// character, leaking prefix-match length to an attacker who can measure
// response times. Both sides are length-normalized through SHA-256 before
// crypto.timingSafeEqual — the digest step also avoids the length-mismatch
// throw (and the length oracle an early-exit length check would reintroduce).
//
// Limits guessing: ten wrong passwords may come at once, and one more each
// second. Past that every password is refused, the right one included, because
// accepting it would answer the guess. The wait for one user is about a second.
// The function stays synchronous on purpose: with a promise, one caller that
// forgot `await` would accept any password.
const FREE_FAILURES = 10;
const FAILURE_COST_MS = 1000;

// When the failures so far are paid off, on the monotonic clock. Kept on
// globalThis because Next may give each route its own copy of this module.
const PAID_OFF_AT = Symbol.for('aparture.passwordFailuresPaidOffAt');

export function checkAccessPassword(password) {
  const configured = process.env.ACCESS_PASSWORD;
  if (!configured || !password || typeof password !== 'string') return false;

  const now = performance.now();
  const paidOffAt = Math.max(globalThis[PAID_OFF_AT] ?? 0, now);
  if (paidOffAt - now > (FREE_FAILURES - 1) * FAILURE_COST_MS) return false;

  const provided = createHash('sha256').update(password, 'utf8').digest();
  const expected = createHash('sha256').update(configured, 'utf8').digest();
  const matches = timingSafeEqual(provided, expected);
  if (!matches) globalThis[PAID_OFF_AT] = paidOffAt + FAILURE_COST_MS;
  return matches;
}
