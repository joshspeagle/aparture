// The claims audit's result: the verdict it implies, which of two audited drafts
// is better, and what the writer is told about the flagged claims.

/** Marks a card that salvageBriefing wrote for a paper the model left out. */
export const PLACEHOLDER_PITCH = 'Added by Aparture: the briefing model left this paper out.';

/** IDs of the papers a draft has no card of its own for. */
export const placeholderIds = (briefing) =>
  briefing.papers.filter((p) => p.onelinePitch === PLACEHOLDER_PITCH).map((p) => p.arxivId);

const VERDICT_RANK = { NO: 0, MAYBE: 1, YES: 2 };

const unsupported = (claims) => claims.filter((c) => c.severity === 'unsupported').length;

/**
 * The verdict that a list of flagged claims supports. The auditor's own
 * verdict counts only when it reports a problem and lists none: that is no
 * pass, and there is no claim to correct.
 */
export function verdictFromClaims(claims, stated) {
  if (unsupported(claims) > 0) return 'YES';
  return claims.length > 0 || stated !== 'NO' ? 'MAYBE' : 'NO';
}

/**
 * Negative when draft `a` is better than `b`, positive when it is worse. A
 * placeholder card makes no claims, so missing cards count before the audit.
 */
export function compareDrafts(a, b) {
  return (
    placeholderIds(a.briefing).length - placeholderIds(b.briefing).length ||
    VERDICT_RANK[a.check.verdict] - VERDICT_RANK[b.check.verdict] ||
    unsupported(a.check.flaggedClaims) - unsupported(b.check.flaggedClaims) ||
    a.check.flaggedClaims.length - b.check.flaggedClaims.length
  );
}

/** Instructions for the second draft (`retryHint` of /api/synthesize). */
export function renderRetryHint(briefing, check) {
  const claims = check.flaggedClaims.map(
    (c) => `- "${c.excerpt}" (${c.paperArxivId || 'several papers'}, ${c.severity}): ${c.concern}`
  );
  const missing = placeholderIds(briefing);
  return [
    'An audit compared your previous draft with the source material and flagged these claims:',
    '',
    ...claims,
    '',
    "Return the same briefing with each flagged claim corrected to what the paper's `abstract` or `fullReport` says, or removed when neither supports it. Keep the rest of the draft as it is, and add no new factual claims.",
    ...(missing.length > 0
      ? [
          '',
          `The draft has no real card for these papers: ${missing.join(', ')}. Aparture filled the gaps with placeholder text. Write each of these cards from the paper's own material, and place it in the theme it belongs to.`,
        ]
      : []),
    '',
    'Your previous draft:',
    '',
    JSON.stringify(briefing, null, 2),
  ].join('\n');
}
