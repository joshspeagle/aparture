import { Download, FileAudio, Loader2, Send } from 'lucide-react';
import Alert from '../ui/Alert.jsx';
import Card from '../ui/Card.jsx';
import Button from '../ui/Button.jsx';
import Select from '../ui/Select.jsx';
import ModelSelect from '../ui/ModelSelect.jsx';
import EpisodeMaker from '../podcast/EpisodeMaker.jsx';
import EpisodePlayer from '../podcast/EpisodePlayer.jsx';
import HeldScript from '../podcast/HeldScript.jsx';
import NotebookSent from '../podcast/NotebookSent.jsx';
import { usePodcast, usePodcastSettings } from '../../hooks/usePodcast.js';
import {
  PODCAST_LENGTHS,
  PODCAST_LENGTH_IDS,
  podcastLengthInfo,
} from '../../lib/notebooklm/podcastLength.js';

// What the work on this briefing's podcast came to, or is doing now. The
// status line stays mounted, so a screen reader announces each change.
function PodcastProgress({ podcast }) {
  return (
    <>
      <p className="podcast-progress" role="status">
        {podcast.busy && <Loader2 className="w-4 h-4 animate-spin" />} {podcast.status}
      </p>
      <Alert>{podcast.error}</Alert>
      {podcast.mineBusy && podcast.cancel && <Button onClick={podcast.cancel}>Cancel</Button>}
    </>
  );
}

/**
 * @param {Object} props
 * @param {Object} props.entry  what lib/daily/podcastInput.js returns for a briefing
 */
export default function NotebookLMCard({ entry }) {
  const [settings, updateSettings] = usePodcastSettings(entry.textModel);
  const podcast = usePodcast(entry, settings);

  const disabled = podcast.busy;
  const length = podcastLengthInfo(settings.length);
  const paperCount = entry.briefing.papers.length;
  const canMake = paperCount > 0;

  return (
    <Card className="podcast-card" style={{ marginTop: 'var(--aparture-space-6)' }}>
      <h2>
        <FileAudio className="w-5 h-5" /> Podcast
      </h2>
      {podcast.episode && <EpisodePlayer episode={podcast.episode} />}

      <div className="podcast-options">
        <label>
          Length
          <Select
            value={length.id}
            onChange={(e) => updateSettings({ length: e.target.value })}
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
          <ModelSelect
            value={settings.textModel}
            onChange={(e) => updateSettings({ textModel: e.target.value })}
            disabled={disabled}
          />
        </label>
      </div>

      <PodcastProgress podcast={podcast} />

      {!canMake && (
        <p className="podcast-note">
          This briefing explains no paper, so no podcast can be made from it.
        </p>
      )}

      <h3>Made in Gemini Notebook</h3>
      <p className="podcast-note">
        Google&apos;s notebook hosts follow an episode plan that a model writes from the briefing
        and the notes on each paper. Download the files as a ZIP and add the <code>.md</code> files,
        except <code>INSTRUCTIONS.md</code>, to a new notebook, or have Aparture send them there.
        Then paste the focus prompt into the audio overview&apos;s customization box and generate.
        The notebook&apos;s own length option, where it offers one, decides the final length more
        than the focus prompt does: for a {length.label} episode, choose{' '}
        <strong>{length.notebookOption}</strong> there.
      </p>
      <div className="podcast-actions">
        <Button variant="primary" disabled={disabled || !canMake} onClick={podcast.downloadBundle}>
          <Download className="w-4 h-4" /> Generate podcast bundle
        </Button>
        <Button disabled={disabled || !canMake} onClick={podcast.sendToNotebook}>
          <Send className="w-4 h-4" /> Send to Gemini Notebook
        </Button>
      </div>
      {podcast.sent && <NotebookSent sent={podcast.sent} />}

      {canMake && (
        <details>
          <summary>
            <h3>Made by Aparture</h3>
          </summary>
          <EpisodeMaker
            podcast={podcast}
            settings={settings}
            updateSettings={updateSettings}
            paperCount={paperCount}
            disabled={disabled}
          />
        </details>
      )}
      {/* Outside the closed section, so a waiting script is never hidden. */}
      <HeldScript podcast={podcast} disabled={disabled} />
    </Card>
  );
}
