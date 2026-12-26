import { FileAudio } from 'lucide-react';
import Button from '../ui/Button.jsx';
import Select from '../ui/Select.jsx';
import { formatUsd } from '../../lib/analyzer/costEstimate.js';
import { estimateEpisodeCost } from '../../lib/podcast/cost.js';
import { SPEECH_MODELS, SPEECH_VOICES } from '../../utils/speechModels.js';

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

  return (
    <div>
      <p className="podcast-note">
        A two-host conversation about the day&apos;s papers, written from the briefing and the full
        reports. The script is checked against the papers before Google&apos;s voices read it.
        {cost === null
          ? ' There is no cost estimate, because this text model has no listed price.'
          : ` This episode would cost about ${formatUsd(cost)}.`}
      </p>
      <div className="podcast-options">
        {['A', 'B'].map((host) => (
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

      <Button variant="primary" disabled={disabled} onClick={() => podcast.makeEpisode(settings)}>
        <FileAudio className="w-4 h-4" />{' '}
        {podcast.episode ? 'Make the episode again' : 'Make episode'}
      </Button>
    </div>
  );
}
