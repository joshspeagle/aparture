// Resolve the client-supplied `callModelMode` body field into the mode object
// actually passed to callModel.
//
// Fixture mode ({mode: 'fixture', fixturesDir}) bypasses the credential check
// and makes the server read `<fixturesDir>/<hash>.json` from its filesystem —
// that is a test-only affordance, never a production one. Outside the test
// environment we ignore the client's value entirely and force live mode. Vitest
// sets NODE_ENV=test, so fixture-based tests are unaffected.
export function resolveCallModelMode(callModelMode) {
  if (process.env.NODE_ENV !== 'test') return { mode: 'live' };
  return callModelMode ?? { mode: 'live' };
}
