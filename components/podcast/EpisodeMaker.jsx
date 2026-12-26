import { FileAudio } from 'lucide-react';
import Button from '../ui/Button.jsx';
import Select from '../ui/Select.jsx';
import { formatUsd } from '../../lib/analyzer/costEstimate.js';
import { estimateEpisodeCost } from '../../lib/podcast/cost.js';
import { OWN_SERVICE_ID, SPEECH_MODELS, SPEECH_VOICES } from '../../utils/speechModels.js';

// The controls for making a new episode of the briefing on screen.
export default function EpisodeMaker({
  podcast,
  settings,
  updateSettings,
  length,
  textModel,
  paperCount,
  disabled,
}) {
  const cost = estimateEpisodeCost({
    length,
    paperCount,
    textModel,
    speechModel: settings.speechModel,
  });

  const ownService = settings.speechModel === OWN_SERVICE_ID;

  return (
    <div>
      <p className="podcast-note">
        A two-host conversation about the day&apos;s papers, written from the briefing and the full
        reports. The script is checked against the papers before the voices read it.
        {cost !== null &&
          (ownService
            ? ` The script would cost about ${formatUsd(cost)}, and your speech service may charge for the voices.`
            : ` This episode would cost about ${formatUsd(cost)}.`)}
      </p>
      <div className="podcast-options">
        {(ownService ? [] : ['A', 'B']).map((host) => (
          <label key={host}>
            Voice {host}
            <Select
              value={settings[host]}
              onChange={(e) => updateSettings({ [host]: e.target.value })}
              disabled={disabled}
            >
              {SPEECH_VOICES.map((voice) => (
                <option key={voice}>{voice}</option>
              ))}
            </Select>
          </label>
        ))}
        <label>
          Speech model
          <Select
            value={settings.speechModel}
            onChange={(e) => updateSettings({ speechModel: e.target.value })}
            disabled={disabled}
          >
            {Object.entries(SPEECH_MODELS).map(([id, model]) => (
              <option key={id} value={id}>
                {model.name}
              </option>
            ))}
          </Select>
        </label>
      </div>

      {ownService && (
        <p className="podcast-note">
          The service&apos;s address and its two voices are set in <code>.env.local</code>. It reads
          one line at a time, so pauses, laughs, and reactions are left out.
        </p>
      )}

      <Button variant="primary" disabled={disabled} onClick={() => podcast.makeEpisode(settings)}>
        <FileAudio className="w-4 h-4" />{' '}
        {podcast.episode ? 'Make the episode again' : 'Make episode'}
      </Button>
    </div>
  );
}
