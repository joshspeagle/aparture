/**
 * The verdict that a list of flagged claims supports. The auditor's own
 * verdict counts only when it reports a problem and lists none: that is no
 * pass, and there is no claim to correct.
 */
export function verdictFromClaims(claims, stated) {
  if (claims.some((c) => c.severity === 'unsupported')) return 'YES';
  return claims.length > 0 || stated !== 'NO' ? 'MAYBE' : 'NO';
}
