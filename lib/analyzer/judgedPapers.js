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

/**
 * Papers whose filter or scoring calls failed and that no later call scored,
 * zeros included. They stay out of the seen-papers index.
 */
export function unjudgedIds(filterResults, results) {
  const failed = results?.failedPapers ?? [];
  const scored = new Set(judgedPapers(results).map((p) => p.id));
  const filterFailed = ['yes', 'maybe', 'no']
    .flatMap((bucket) => filterResults?.[bucket] ?? [])
    .filter((p) => p.filterFailed);
  const ids = [...failed.filter((p) => p.notScored), ...filterFailed].map((p) => p.id);
  return [...new Set(ids)].filter((id) => !scored.has(id));
}
