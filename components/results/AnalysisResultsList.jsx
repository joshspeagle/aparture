import { FileText } from 'lucide-react';
import Card from '../ui/Card.jsx';
import TestModeBadge from '../ui/TestModeBadge.jsx';
import { isTestResults } from '../../lib/analyzer/runInfo.js';

export default function AnalysisResultsList({ results, abstractOnlyPapers, renderPaperCard }) {
  if (results.scoredPapers.length === 0 && results.finalRanking.length === 0) return null;

  // Two sections (deep-analyzed papers above, abstract-only below) once the
  // run has chosen papers for PDF analysis, which fills finalRanking. The
  // stage cannot decide this, because it is not stored and a reload loses it.
  const showTwoSections = results.finalRanking.length > 0;
  // Until every paper is read, finalRanking holds the whole set to read. The
  // shortlist is cut from it afterwards.
  const isReading = results.finalRanking.some((p) => p.finalScore == null);

  return (
    <Card>
      <div
        style={{ display: 'flex', alignItems: 'center', marginBottom: 'var(--aparture-space-4)' }}
      >
        <FileText
          className="w-5 h-5"
          style={{ marginRight: '8px', color: 'var(--aparture-success-text)' }}
        />
        <h2
          style={{
            fontFamily: 'var(--aparture-font-sans)',
            fontSize: 'var(--aparture-text-xl)',
            fontWeight: 600,
            color: 'var(--aparture-ink)',
          }}
        >
          {showTwoSections ? 'Analysis Results' : 'Scored Papers'}
        </h2>
        {isTestResults(results) && <TestModeBadge label="TEST DATA" />}
      </div>

      {showTwoSections ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--aparture-space-6)' }}>
          <div>
            <h3
              style={{
                fontFamily: 'var(--aparture-font-sans)',
                fontSize: 'var(--aparture-text-lg)',
                fontWeight: 500,
                marginBottom: 'var(--aparture-space-3)',
                color: 'var(--aparture-info-text)',
              }}
            >
              {isReading ? 'Papers to Analyze' : 'Final Shortlist'} ({results.finalRanking.length})
            </h3>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                maxHeight: '1000px',
                overflowY: 'auto',
                paddingRight: '8px',
              }}
            >
              {results.finalRanking.map((paper, idx) => renderPaperCard(paper, idx, true))}
            </div>
          </div>

          {abstractOnlyPapers.length > 0 && (
            <div>
              <h3
                style={{
                  fontFamily: 'var(--aparture-font-sans)',
                  fontSize: 'var(--aparture-text-lg)',
                  fontWeight: 500,
                  marginBottom: 'var(--aparture-space-3)',
                  color: 'var(--aparture-mute)',
                }}
              >
                Abstract-Only Scores ({abstractOnlyPapers.length})
              </h3>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  maxHeight: '750px',
                  overflowY: 'auto',
                  paddingRight: '8px',
                }}
              >
                {abstractOnlyPapers.map((paper, idx) =>
                  renderPaperCard(paper, results.finalRanking.length + idx, false)
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            maxHeight: '500px',
            overflowY: 'auto',
            paddingRight: '8px',
          }}
        >
          {results.scoredPapers.map((paper, idx) => renderPaperCard(paper, idx, false))}
        </div>
      )}
    </Card>
  );
}
