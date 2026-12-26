import { Download, FileAudio, Loader2, Send } from 'lucide-react';
import Card from '../ui/Card.jsx';
import Button from '../ui/Button.jsx';
import Select from '../ui/Select.jsx';
import EpisodeMaker from '../podcast/EpisodeMaker.jsx';
import EpisodePlayer from '../podcast/EpisodePlayer.jsx';
import HeldScript from '../podcast/HeldScript.jsx';
import NotebookSent from '../podcast/NotebookSent.jsx';
import { papersOfBriefing, usePodcast, useVoiceSettings } from '../../hooks/usePodcast.js';
import { useAnalyzerStore } from '../../stores/analyzerStore.js';
import { AVAILABLE_MODELS } from '../../utils/models.js';
import {
  PODCAST_LENGTHS,
  PODCAST_LENGTH_IDS,
  podcastLengthInfo,
} from '../../lib/notebooklm/podcastLength.js';

function PodcastFrame({ children }) {
  return (
    <Card className="podcast-card" style={{ marginTop: 'var(--aparture-space-6)' }}>
      <h2>
        <FileAudio className="w-5 h-5" /> Podcast
      </h2>
      {children}
    </Card>
  );
}

// What the work on this briefing's podcast came to, or is doing now. The
// status line stays mounted, so a screen reader announces each change.
function PodcastProgress({ podcast }) {
  return (
    <>
      <p className="podcast-progress" role="status">
        {podcast.busy && <Loader2 className="w-4 h-4 animate-spin" />} {podcast.status}
      </p>
      {podcast.error && (
        <p className="podcast-warning" role="alert">
          {podcast.error}
        </p>
      )}
    </>
  );
}

// An older briefing's saved episode, or its script if the voices never
// finished. A new script can't be written for it: that needs the papers of
// the run, and the session holds only the latest run's.
export function SavedEpisodeCard({ entry }) {
  const podcast = usePodcast(entry);
  const [settings] = useVoiceSettings();
  if (!podcast.episode && !podcast.held) return null;
  return (
    <PodcastFrame>
      {podcast.episode && <EpisodePlayer episode={podcast.episode} />}
      <PodcastProgress podcast={podcast} />
      <HeldScript podcast={podcast} settings={settings} />
    </PodcastFrame>
  );
}

export default function NotebookLMCard({
  podcastDuration,
  setPodcastDuration,
  notebookLMModel,
  setNotebookLMModel,
  notebookLMGenerating,
  notebookLMStatus,
  notebookLMContent,
  onGenerateNotebookLM,
  processing,
  currentBriefing,
}) {
  const podcast = usePodcast(currentBriefing);
  const [settings, updateSettings] = useVoiceSettings();
  const results = useAnalyzerStore((s) => s.results);
  if (!currentBriefing) return null;

  const disabled = notebookLMGenerating || processing.isRunning || podcast.busy;
  const length = podcastLengthInfo(podcastDuration);
  const paperCount = papersOfBriefing(currentBriefing, results.finalRanking).length;
  const hasPapers =
    paperCount > 0 && paperCount === currentBriefing.briefing.papers.length && !results.fromDryRun;
  // Real models would be billed for mock papers.
  const fromDryRun = Boolean(currentBriefing.generationMetadata?.testMode);
  const canMake = hasPapers && !fromDryRun;

  return (
    <PodcastFrame>
      {podcast.episode && <EpisodePlayer episode={podcast.episode} />}

      <div className="podcast-options">
        <label>
          Length
          <Select
            value={length.id}
            onChange={(e) => setPodcastDuration(e.target.value)}
            disabled={disabled}
          >
            {PODCAST_LENGTH_IDS.map((id) => (
              <option key={id} value={id}>
                {PODCAST_LENGTHS[id].label} ({PODCAST_LENGTHS[id].range})
              </option>
            ))}
          </Select>
        </label>
        <label>
          Model
          <Select
            value={notebookLMModel}
            onChange={(e) => setNotebookLMModel(e.target.value)}
            disabled={disabled}
          >
            {AVAILABLE_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </label>
      </div>

      <PodcastProgress podcast={podcast} />

      <h3>Made by Aparture</h3>
      {canMake ? (
        <EpisodeMaker
          podcast={podcast}
          settings={settings}
          updateSettings={updateSettings}
          length={length.id}
          textModel={notebookLMModel}
          paperCount={paperCount}
          disabled={disabled}
        />
      ) : (
        <p className="podcast-note">
          {fromDryRun
            ? 'This briefing came from a dry run, so there are no real papers to talk about.'
            : "An episode needs this briefing's papers, and they are no longer all loaded."}
        </p>
      )}

      <HeldScript podcast={podcast} settings={settings} disabled={disabled} />

      <h3>Made in Gemini Notebook</h3>
      <p className="podcast-note">
        Google&apos;s notebook hosts talk about the briefing, a podcast outline, and each
        paper&apos;s deep analysis. Send the files to a new notebook, or download them as a ZIP and
        add the <code>.md</code> files yourself. Then paste the focus prompt into the audio
        overview&apos;s customization box and generate. The notebook&apos;s own length option, where
        it offers one, decides the final length more than the focus prompt does: for a{' '}
        {length.label} episode, choose <strong>{length.notebookOption}</strong> there.
      </p>
      <div className="podcast-actions">
        <Button disabled={disabled || !canMake} onClick={podcast.sendToNotebook}>
          <Send className="w-4 h-4" /> Send to Gemini Notebook
        </Button>
        <Button disabled={disabled} onClick={onGenerateNotebookLM}>
          {notebookLMGenerating ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> Building bundle…
            </>
          ) : (
            <>
              <Download className="w-4 h-4" /> Generate podcast bundle
            </>
          )}
        </Button>
      </div>
      {podcast.sent && <NotebookSent sent={podcast.sent} />}

      {notebookLMStatus && !notebookLMGenerating && (
        <p
          style={{
            marginTop: 'var(--aparture-space-2)',
            fontSize: 'var(--aparture-text-sm)',
            color: notebookLMContent ? 'var(--aparture-ink)' : 'var(--aparture-accent-text)',
          }}
        >
          {notebookLMStatus}
        </p>
      )}
    </PodcastFrame>
  );
}
