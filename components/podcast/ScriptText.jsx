import { PAPER_MARK, wordsOf } from '../../lib/podcast/speakableId.js';

// One turn's text with each [[arXiv ID]] as a link to the paper.
function TurnText({ text }) {
  // split() with a capture group puts the IDs at the odd positions.
  return text.split(PAPER_MARK).map((piece, i) =>
    i % 2 === 1 ? (
      <a
        key={i}
        href={`https://arxiv.org/abs/${piece}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`arXiv:${piece} (opens in a new tab)`}
      >
        arXiv:{piece}
      </a>
    ) : (
      piece
    )
  );
}

// A script as the reader sees it: what the claims check flagged, then every
// turn under its chapter.
export default function ScriptText({ chapters, flaggedClaims = [] }) {
  return (
    <div className="podcast-script">
      {flaggedClaims.length > 0 && (
        <ul aria-label="Flagged claims">
          {flaggedClaims.map((claim, i) => (
            <li key={i}>
              “{claim.excerpt}”{claim.paperArxivId ? ` (arXiv:${claim.paperArxivId})` : ''}:{' '}
              {claim.concern}
            </li>
          ))}
        </ul>
      )}
      {chapters.map((chapter, i) => (
        <section key={i}>
          <h4>{chapter.title}</h4>
          {chapter.turns.map((turn, j) => (
            <p key={j}>
              <strong>{turn.speaker}:</strong> <TurnText text={wordsOf(turn.text)} />
            </p>
          ))}
        </section>
      ))}
    </div>
  );
}
