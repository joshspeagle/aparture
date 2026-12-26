// Build + download the markdown analysis report.
// Extracted from components/ArxivAnalyzer.js (Phase 1.5.1 F4a).

import { localDateStr } from '../dates.js';
import { shortAuthors } from '../shortAuthors.js';

/**
 * The paper counts of a run, for the report and the card that offers it.
 * `screened` is null when the run's paper list is gone, which happens after a
 * reload that could not read the session file.
 */
export function reportCounts(results) {
  return {
    screened: results.allPapers?.length || null,
    // The run counts its PDF reads, because Final Shortlist can cut papers that were read.
    analyzed: results.pdfReadCount ?? results.finalRanking.filter((p) => p.deepAnalysis).length,
    ranked: results.finalRanking.length,
  };
}

export function buildReportMarkdown({ results, processingTiming, config }) {
  // Results saved by older versions do not hold their run's settings.
  const settings = results.runSettings ?? config;
  const counts = reportCounts(results);
  const timestamp = new Date().toLocaleString();
  const duration = processingTiming.duration ? Math.round(processingTiming.duration / 60000) : 0;

  const header = `# Aparture Analysis Report

**Generated:** ${timestamp}
**Duration:** ${duration} minutes
**Abstracts Screened:** ${counts.screened ?? 'unknown'}
**Papers Analyzed:** ${counts.analyzed}
**Final Report:** ${counts.ranked}
**Categories:** ${settings.selectedCategories.join(', ')}
**Models Used:** ${settings.useQuickFilter ? settings.filterModel + ' (filter), ' : ''}${settings.scoringModel} (scoring), ${settings.pdfModel} (PDF analysis)

---

`;

  const papers = results.finalRanking
    .map((paper, idx) => {
      const authorTag = shortAuthors(paper.authors, ' & ') || 'Unknown';

      return `## ${idx + 1}. ${paper.title}

**Score:** ${(paper.finalScore ?? paper.relevanceScore ?? 0).toFixed(1)}/10
**arXiv ID:** [${paper.id}](https://arxiv.org/abs/${paper.id})
**Authors:** ${authorTag}

### Relevance Assessment
${paper.deepAnalysis?.relevanceAssessment || paper.scoreJustification}

### Key Findings
${paper.deepAnalysis?.keyFindings || 'N/A'}

### Methodology
${paper.deepAnalysis?.methodology || 'N/A'}

### Limitations
${paper.deepAnalysis?.limitations || 'N/A'}

### Detailed Technical Summary
${paper.deepAnalysis?.summary || 'No deep analysis available'}

---`;
    })
    .join('\n\n');

  return header + papers;
}

export function downloadBlob(content, filename, mimeType = 'text/plain') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Glue layer: composes buildReportMarkdown + downloadBlob; covered indirectly
// by their unit tests. A direct test would need a headless-browser harness for
// the click-to-download side effect.
export function exportAnalysisReport({ results, processingTiming, config }) {
  const content = buildReportMarkdown({ results, processingTiming, config });
  const startDate = processingTiming?.startTime ? new Date(processingTiming.startTime) : new Date();
  const dateStr = Number.isNaN(startDate.getTime()) ? localDateStr() : localDateStr(startDate);
  const durationStr = processingTiming.duration
    ? `_${Math.round(processingTiming.duration / 60000)}min`
    : '';
  const filename = `${dateStr}_arxiv_analysis${durationStr}.md`;
  downloadBlob(content, filename);
}
