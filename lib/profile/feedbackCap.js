// Stars, dismissals, overrides, notes and answers are short, so more of them fit.
export const REACTION_CAP = 100;

/**
 * Bounds what one suggest-profile request sends: the most recent `commentCap`
 * paper comments, as many general comments, and REACTION_CAP events of every
 * other type. Event types not listed here are left out.
 *
 * @param {Array<{id: string, type: string, timestamp: number}>} events
 * @param {{commentCap?: number, weighedIds?: Iterable<string>}} opts
 *   `weighedIds`: events that an automatic round already sent. They give way to
 *   the others, so that each event is sent at least once.
 * @returns {{kept: Array, dropped: Array, stats: object}} `stats` counts the
 *   events kept per type, and the comments before the cap, for the reader.
 */
export function applyCap(events, { commentCap = 30, weighedIds = [] } = {}) {
  const weighed = new Set(weighedIds);
  const queue = [...events].sort(
    (a, b) => weighed.has(a.id) - weighed.has(b.id) || b.timestamp - a.timestamp
  );
  const kept = [];
  const dropped = [];
  const take = (type, cap) => {
    const ofType = queue.filter((e) => e.type === type);
    kept.push(...ofType.slice(0, cap));
    dropped.push(...ofType.slice(cap));
    return { total: ofType.length, kept: Math.min(ofType.length, cap) };
  };

  const stars = take('star', REACTION_CAP);
  const dismisses = take('dismiss', REACTION_CAP);
  const paperComments = take('paper-comment', commentCap);
  const generalComments = take('general-comment', commentCap);
  const scopedFeedback = take('scoped-feedback', REACTION_CAP);
  const filterOverrides = take('filter-override', REACTION_CAP);
  const answers = take('answer', REACTION_CAP);

  return {
    kept,
    dropped,
    stats: {
      starCount: stars.kept,
      dismissCount: dismisses.kept,
      paperCommentTotal: paperComments.total,
      paperCommentKept: paperComments.kept,
      generalCommentTotal: generalComments.total,
      generalCommentKept: generalComments.kept,
      scopedFeedback: scopedFeedback.kept,
      filterOverride: filterOverrides.kept,
      answer: answers.kept,
      trimmed: dropped.length > 0,
    },
  };
}
