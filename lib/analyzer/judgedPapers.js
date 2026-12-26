/**
 * The papers that the model scored, zeros included. `failedPapers` also holds
 * the ones whose scoring calls failed, which carry `notScored`.
 */
export function judgedPapers(results) {
  return [
    ...(results?.scoredPapers ?? []),
    ...(results?.failedPapers ?? []).filter((p) => !p.notScored),
  ];
}
