/**
 * The revisions to list for one named profile. All profiles share one list,
 * and `profileName` says whose text a revision holds. Revisions without a name
 * are older than that field. Those of a deleted profile stay listed, because
 * nothing else holds its text any more.
 */
export function historyOf(revisions, activeProfileName, profiles) {
  return (revisions ?? []).filter(
    ({ profileName }) =>
      !profileName ||
      profileName === activeProfileName ||
      !Object.hasOwn(profiles ?? {}, profileName)
  );
}
