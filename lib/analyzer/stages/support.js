// Module-level pure helpers shared by the pipeline stage modules.
// Extracted from lib/analyzer/pipeline.js as part of the stages/ split.

import { announcedOn, returnsFrom } from '../../arxiv/coverage.js';

/** The provider's own explanation of a failure, where one came with it. */
export const failureReason = (error) => error.details ?? error.message;

/**
 * The run's coverage, moved back to the first announcement among `papers`.
 * They were never judged, and the next run continues from this date, so they
 * come back then. Papers already seen are dropped again by the dedupe pass.
 * Fill-up papers predate the window and do not count (see coverageOf). The date
 * stays inside the harvest, because a first run left the batches before it out.
 */
export function coverageWithout(papers, coverage) {
  if (!coverage?.through) return coverage;
  const { from, start = from, through } = coverage;
  const dates = papers.filter((p) => announcedOn(p) >= from).map(returnsFrom);
  if (dates.length === 0) return coverage;
  const first = dates.sort()[0];
  const returning = first < start ? start : first;
  return {
    ...coverage,
    latest: coverage.latest ?? through,
    through: returning < through ? returning : through,
  };
}
