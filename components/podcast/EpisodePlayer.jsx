import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { formatUsd } from '../../lib/analyzer/costEstimate.js';
import { episodeCost } from '../../lib/podcast/cost.js';
import { loadEpisodeAudio } from '../../lib/podcast/episodeClient.js';
import { useAppStore } from '../../stores/appStore.js';
import { OWN_SERVICE_ID } from '../../utils/speechModels.js';
import Alert from '../ui/Alert.jsx';
import ScriptText from './ScriptText.jsx';

const clock = (seconds) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

// Plays a saved episode, with its chapters and transcript. The recording is
// fetched with the password header, which an <audio src> can't send, and
// played from a blob URL.
export default function EpisodePlayer({ episode }) {
  // createdAt changes when the episode is made again under the same id. The
  // key then starts a fresh player, with no trace of the old recording.
  return <Player key={`${episode.id} ${episode.createdAt}`} episode={episode} />;
}

function Player({ episode }) {
  const password = useAppStore((s) => s.password);
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  const player = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl = null;
    loadEpisodeAudio(episode.id, password)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [episode.id, password]);

  const playFrom = (seconds) => {
    if (!player.current) return;
    player.current.currentTime = seconds;
    player.current.play()?.catch?.(() => {});
  };

  const cost = episodeCost(episode);
  return (
    <div className="podcast-episode">
      <h3>{episode.title}</h3>
      <p className="podcast-note">
        {clock(episode.seconds)}
        {cost !== null &&
          ` · about ${formatUsd(cost)}${episode.speechModel === OWN_SERVICE_ID ? ' for the script' : ''}`}{' '}
        · AI-generated voices
      </p>
      {failed && <Alert>The recording could not be loaded.</Alert>}
      {url && (
        <>
          {/* The transcript below is the text alternative. */}
          <audio ref={player} controls src={url} aria-label={episode.title} />
          <a
            className="podcast-download"
            href={url}
            download={`aparture-podcast-${episode.date ?? episode.id}.wav`}
          >
            <Download className="w-4 h-4" /> Download audio (WAV)
          </a>
        </>
      )}
      <ol className="podcast-chapters">
        {episode.chapters.map((chapter, i) => (
          <li key={`${chapter.start}-${i}`}>
            <button
              type="button"
              disabled={!url}
              aria-label={`Play from ${clock(chapter.start)}, ${chapter.title}`}
              onClick={() => playFrom(chapter.start)}
            >
              {clock(chapter.start)}
            </button>{' '}
            {chapter.title}
          </li>
        ))}
      </ol>
      {episode.check?.flaggedClaims?.length > 0 && (
        <p className="podcast-warning">
          The claims check flagged {episode.check.flaggedClaims.length} of this episode&apos;s
          claims. They are listed with the transcript.
        </p>
      )}
      <details>
        <summary>Transcript</summary>
        <ScriptText chapters={episode.chapters} flaggedClaims={episode.check?.flaggedClaims} />
      </details>
    </div>
  );
}
