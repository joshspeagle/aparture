// Source corpus for the claims check (/api/check-briefing).
//
// The check must judge a text against the SAME material its writer was given, or
// grounded claims look unsupported. The podcast's prompts (lib/podcast/prompts.js)
// render the papers with this function too.

import { wrapPaper } from '../llm/paperBatch.js';

const fieldLines = (label, value) => (value ? [`  ${label}: ${value}`] : []);

export function renderCheckCorpus(papers) {
  if (!Array.isArray(papers) || papers.length === 0) return '(no papers)';
  return papers
    .map((p) => {
      const lines = [`  Title: ${p.title ?? ''}`];
      lines.push(...fieldLines('Authors', p.authors?.join(', ')));
      lines.push(...fieldLines('Read', p.readStatus));

      const engagement = p.engagement ?? {};
      const marks = [engagement.starred && 'starred', engagement.dismissed && 'dismissed'].filter(
        Boolean
      );
      if (marks.length > 0) lines.push(`  User engagement: ${marks.join(', ')}`);
      const comments = Array.isArray(engagement.comments)
        ? engagement.comments.filter((c) => typeof c === 'string' && c.trim())
        : [];
      if (comments.length > 0) {
        lines.push('  User comments:', ...comments.map((c) => `    - ${c}`));
      }

      lines.push(...fieldLines('Abstract', p.abstract));
      lines.push(...fieldLines('Full report', p.fullReport));
      return wrapPaper(`id="${p.arxivId}"`, lines.join('\n'));
    })
    .join('\n\n');
}
