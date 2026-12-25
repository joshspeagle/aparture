import Button from '../ui/Button.jsx';
import { formatCoverage } from '../../lib/arxiv/coverage.js';
import { MAX_CATCH_UP_DAYS } from '../../lib/arxiv/window.js';

// Shown in place of Start after a long break, before anything is fetched or
// billed: a run can cover every announcement since the last briefing or the
// newest one alone.
export default function CatchUpChoice({ gap, onStartAll, onStartLatest, onCancel }) {
  return (
    <div role="group" aria-labelledby="catch-up-question">
      <p
        id="catch-up-question"
        style={{
          fontFamily: 'var(--aparture-font-sans)',
          fontSize: 'var(--aparture-text-sm)',
          color: 'var(--aparture-ink)',
          margin: '0 0 var(--aparture-space-3)',
        }}
      >
        Your last briefing covered papers announced through {formatCoverage(gap.covered)}. arXiv has
        made about {gap.announcements} announcements since then.
        {gap.capped &&
          ` A run reaches back ${MAX_CATCH_UP_DAYS} days at most, so it leaves older announcements out.`}{' '}
        Covering every announcement in reach screens more papers and costs more. Choosing the newest
        leaves the others out for good.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--aparture-space-3)' }}>
        <Button variant="primary" onClick={onStartAll}>
          Cover every announcement
        </Button>
        <Button variant="secondary" onClick={onStartLatest}>
          Newest announcement only
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Not now
        </Button>
      </div>
    </div>
  );
}
