// What a gate row shows under the title, so that the reader can judge the
// paper: its authors, the arXiv page, and the abstract on request. Shared by
// the filter and score gates.

import { shortAuthors } from '../../lib/shortAuthors.js';

const MUTED_TEXT = {
  fontFamily: 'var(--aparture-font-sans)',
  fontSize: 'var(--aparture-text-xs)',
  color: 'var(--aparture-mute)',
};

export default function PaperDetails({ paper }) {
  const id = paper.arxivId ?? paper.id;
  const authorText = shortAuthors(paper.authors);
  return (
    <div style={{ ...MUTED_TEXT, marginTop: '4px' }}>
      {authorText && `${authorText} · `}
      <a
        href={`https://arxiv.org/abs/${id}`}
        target="_blank"
        rel="noopener noreferrer"
        style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: '2px' }}
      >
        arXiv:{id}
      </a>
      {paper.abstract && (
        <details style={{ marginTop: '4px' }}>
          <summary style={{ cursor: 'pointer' }}>Abstract</summary>
          <p style={{ color: 'var(--aparture-ink)', lineHeight: 1.5, margin: '4px 0 0 0' }}>
            {paper.abstract}
          </p>
        </details>
      )}
    </div>
  );
}
