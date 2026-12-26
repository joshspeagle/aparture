// Builds the localStorage hot-tier blob for analyzer session state. Heavy
// fields (results.allPapers, results.scoredPapers, full filterResults arrays)
// live in the filesystem cold tier at reports/sessions/<id>.json; the hot
// blob stays under ~600 KB so localStorage quota is never the limit.
//
// The key and shape stay stable so sessions saved by earlier versions keep
// loading. The full session is fetched lazily on mount via
// GET /api/sessions/<id> when sessionId is present.

export function buildHotEntry({
  config,
  sessionId,
  // runInfoOf(results), see lib/analyzer/runInfo.js.
  runInfo,
  // runLogOf(store state), see ./runLog.js.
  runLog,
  finalRanking,
  filterResults,
  processingTiming,
  testState,
  podcastDuration,
  notebookLMModel,
  notebookLMContent,
  password,
  isAuthenticated,
}) {
  return {
    config,
    sessionId,
    results: {
      // Drop allPapers + scoredPapers from the hot tier — re-derivable from
      // the cold-tier file and from lib/arxiv/cache.js. Keep finalRanking
      // (top 30 with deepAnalysis, ~300-500 KB) so the post-refresh "view
      // results" path renders without a network roundtrip. The run's identity
      // stays too, so that dry-run results are never taken for real ones when
      // the session file cannot be read.
      ...runInfo,
      finalRanking: finalRanking ?? [],
    },
    filterResults: {
      total: filterResults?.total ?? 0,
      yesCount: filterResults?.yes?.length ?? 0,
      maybeCount: filterResults?.maybe?.length ?? 0,
      noCount: filterResults?.no?.length ?? 0,
    },
    runLog,
    processingTiming,
    testState,
    notebookLM: {
      duration: podcastDuration,
      model: notebookLMModel,
      content: notebookLMContent,
    },
    password: isAuthenticated ? password : '',
  };
}

// Builds the full session payload posted to the cold tier. Includes
// allPapers + scoredPapers + full filterResults verdicts so a refresh can
// restore the exact pre-refresh UI state. Spreads `results` so other slice
// fields (e.g. `failedPapers` from scoreAbstracts) survive the round-trip.
export function buildColdEntry({ sessionId, results, filterResults, processingTiming }) {
  return {
    id: sessionId,
    timestamp: Date.now(),
    results: {
      ...(results ?? {}),
      allAnalyzedPapers: undefined,
      availablePapers: undefined,
      allPapers: results?.allPapers ?? [],
      scoredPapers: results?.scoredPapers ?? [],
      finalRanking: results?.finalRanking ?? [],
    },
    filterResults: {
      total: filterResults?.total ?? 0,
      yes: filterResults?.yes ?? [],
      maybe: filterResults?.maybe ?? [],
      no: filterResults?.no ?? [],
    },
    processingTiming,
  };
}
