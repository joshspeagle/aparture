// Summarize a run's claim-audit rounds for the briefing colophon.
//
// The checker writes `<run>/audit.json`. When a round's flags send the
// briefing back for revision, the orchestrator renames that file to
// `audit-round<N>.json` before the next round, so the run directory keeps
// every round. The reader is told how many claims were flagged and revised
// across all rounds, not just the last one.

import fs from 'node:fs';
import path from 'node:path';
import { verdictFromClaims } from '../../synthesis/audit.js';

const ROUND_FILE = /^audit-round(\d+)\.json$/;

/**
 * @param {Array<{verdict: string, flaggedClaims?: Array}>} rounds oldest first
 * @returns {string|null} colophon text, or null when no audit ran
 */
export function summarizeAuditRounds(rounds) {
  if (rounds.length === 0) return null;
  const count = (r) => r.flaggedClaims?.length ?? 0;
  const claims = (n) => (n === 1 ? '1 claim' : `${n} claims`);
  const flagged = rounds.reduce((n, r) => n + count(r), 0);
  const last = rounds.at(-1);
  if (count(last) === 0 && last.verdict !== 'NO') {
    return `the last audit round found ${last.verdict === 'YES' ? 'unsupported' : 'uncertain'} claims and did not list them`;
  }
  // A YES sends the briefing to another round (references/briefing.md, Audit),
  // so a run that ends on one was published without its revision checked.
  if (verdictFromClaims(last.flaggedClaims ?? [], last.verdict) === 'YES') {
    return `the last audit round found ${claims(count(last))} unsupported or uncertain, and no later round checked the revision`;
  }
  if (flagged === 0) return 'no unsupported claims found';
  const roundsText = rounds.length === 1 ? 'one audit round' : `${rounds.length} audit rounds`;
  return `${roundsText}; ${claims(flagged)} flagged and revised before publishing`;
}

/**
 * Read `audit-round<N>.json` files (in round order), then `audit.json` if it
 * is not just a copy of the last numbered round.
 *
 * @param {string} runDir
 * @returns {Array<Object>}
 */
export function readAuditRounds(runDir) {
  let names = [];
  try {
    names = fs.readdirSync(runDir);
  } catch {
    return [];
  }
  const read = (name) => {
    try {
      return { text: fs.readFileSync(path.join(runDir, name), 'utf8') };
    } catch {
      return null;
    }
  };
  const numbered = names
    .map((name) => ({ name, m: name.match(ROUND_FILE) }))
    .filter((x) => x.m)
    .sort((a, b) => Number(a.m[1]) - Number(b.m[1]))
    .map((x) => read(x.name))
    .filter(Boolean);
  const latest = names.includes('audit.json') ? read('audit.json') : null;
  const texts = numbered.map((r) => r.text);
  if (latest && texts.at(-1)?.trim() !== latest.text.trim()) texts.push(latest.text);
  return texts.flatMap((t) => {
    try {
      return [JSON.parse(t)];
    } catch {
      return [];
    }
  });
}
