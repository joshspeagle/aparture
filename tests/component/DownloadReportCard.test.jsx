import { it, expect } from 'vitest';
import { render } from '@testing-library/react';
import DownloadReportCard from '../../components/results/DownloadReportCard.jsx';

const papers = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, ...extra }));

it('counts what the run did', () => {
  const read = papers(14, { deepAnalysis: { summary: 's' } });
  const { container } = render(
    <DownloadReportCard
      processingTiming={{ startTime: new Date(), endTime: new Date(), duration: 60000 }}
      processing={{ isRunning: false }}
      results={{
        allPapers: papers(400),
        scoredPapers: papers(90),
        finalRanking: [...read, { id: 'unread', deepAnalysis: null }],
      }}
      onExport={() => {}}
    />
  );
  expect(container.textContent).toContain(
    '400 abstracts screened · 14 papers analyzed · 15 in the report'
  );
});
