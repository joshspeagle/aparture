import TestModeBadge from '../ui/TestModeBadge.jsx';
import { formatCoverage } from '../../lib/arxiv/coverage.js';

// One-line claims-check status for the reading view, so an unaudited or
// flagged briefing is visible without opening "Generation details".
// Returns null for briefings saved before the check was recorded.
export function summarizeAudit(generationMetadata) {
  if (!generationMetadata || !('hallucinationCheck' in generationMetadata)) return null;
  const check = generationMetadata.hallucinationCheck;
  if (!check) {
    return { kind: 'not-run', text: 'claims check did not run' };
  }
  const n = Array.isArray(check.flaggedClaims) ? check.flaggedClaims.length : 0;
  if (n > 0) {
    return { kind: 'flagged', text: `claims check flagged ${n === 1 ? '1 claim' : `${n} claims`}` };
  }
  if (check.verdict === 'NO') return { kind: 'passed', text: 'claims checked' };
  return { kind: 'flagged', text: 'claims check found a problem but listed no claim' };
}

export default function BriefingHeader({
  date,
  papersInFocus,
  papersScreened,
  coverage = null,
  readingTimeMinutes,
  testMode = false,
  audit = null,
  onShowAudit,
}) {
  return (
    <header>
      <div className="meta-line">
        DAILY BRIEFING · {date} · Bringing the arXiv into focus
        {/* Persisted trigger (generationMetadata.testMode), unlike the live
            dryRunInProgress trigger on the run surfaces. */}
        {testMode && <TestModeBadge label="TEST MODE · mock data" />}
      </div>
      <hr className="hairline" />
      <div className="meta-line">
        {/* papersScreened == null means the count wasn't recorded (archives
            predating generationMetadata.papersScreened) — omit the segment
            rather than showing a misleading "0 screened". */}
        {papersInFocus} papers in focus ·{' '}
        {papersScreened != null && <>{papersScreened} screened · </>}
        {coverage?.from && <>announced {formatCoverage(coverage.from, coverage.to)} · </>}~
        {readingTimeMinutes} min
        {audit && (
          <>
            {' · '}
            {audit.kind === 'passed' ? (
              <span data-audit={audit.kind}>{audit.text}</span>
            ) : (
              // Warning text (CLAUDE.md semantic status colours): an
              // unaudited or flagged briefing should catch the eye.
              <button
                type="button"
                data-audit={audit.kind}
                onClick={onShowAudit}
                style={{
                  font: 'inherit',
                  letterSpacing: 'inherit',
                  textTransform: 'inherit',
                  color: 'var(--aparture-warning-text)',
                  textDecoration: 'underline',
                  textUnderlineOffset: '2px',
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                }}
              >
                {audit.text}
              </button>
            )}
          </>
        )}
      </div>
    </header>
  );
}
