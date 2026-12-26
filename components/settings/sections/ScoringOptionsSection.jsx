import Checkbox from '../../ui/Checkbox.jsx';
import Input from '../../ui/Input.jsx';
import Select from '../../ui/Select.jsx';
import { AVAILABLE_MODELS } from '../../../utils/models.js';
import { integerInputPropsFor, FIELD_LABEL_STYLE, HELP_TEXT_STYLE } from '../shared.js';

export default function ScoringOptionsSection({ config, setConfig, processing }) {
  const integerInputProps = integerInputPropsFor({ config, setConfig, processing });
  return (
    <div
      style={{
        marginTop: 'var(--aparture-space-4)',
        paddingTop: 'var(--aparture-space-4)',
        borderTop: '1px solid var(--aparture-hairline)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 'var(--aparture-space-2)',
        }}
      >
        <p
          style={{
            fontFamily: 'var(--aparture-font-sans)',
            fontSize: 'var(--aparture-text-xs)',
            fontWeight: 600,
            color: 'var(--aparture-mute)',
            textTransform: 'uppercase',
            letterSpacing: '0.05em',
            margin: 0,
          }}
        >
          Abstract Scoring Options
        </p>
        <Checkbox
          label="Enable Post-Processing"
          checked={config.enableScorePostProcessing}
          onChange={(e) =>
            setConfig((prev) => ({
              ...prev,
              enableScorePostProcessing: e.target.checked,
            }))
          }
          disabled={processing.isRunning}
        />
      </div>
      <div
        className="settings-field-row"
        style={{ display: 'flex', gap: 'var(--aparture-space-4)' }}
      >
        <div style={{ flex: 1 }}>
          <label htmlFor="setting-scoringBatchSize" style={FIELD_LABEL_STYLE}>
            Scoring Batch Size
          </label>
          <Input {...integerInputProps('scoringBatchSize', 3, 1, 10)} />
          <p style={HELP_TEXT_STYLE}>Papers per API call</p>
        </div>
        <div style={{ flex: 1 }}>
          <label htmlFor="setting-scoringConcurrency" style={FIELD_LABEL_STYLE}>
            Parallel Scoring Calls
          </label>
          <Input {...integerInputProps('scoringConcurrency', 3, 1, 20)} />
          <p style={HELP_TEXT_STYLE}>Max concurrent calls</p>
        </div>
        {config.enableScorePostProcessing && (
          <>
            <div style={{ flex: 1 }}>
              <label htmlFor="setting-postProcessingBatchSize" style={FIELD_LABEL_STYLE}>
                Review Batch Size
              </label>
              <Input {...integerInputProps('postProcessingBatchSize', 5, 3, 10)} />
              <p style={HELP_TEXT_STYLE}>Papers per comparison</p>
            </div>
            <div style={{ flex: 1 }}>
              <label htmlFor="setting-postProcessingConcurrency" style={FIELD_LABEL_STYLE}>
                Parallel Review Calls
              </label>
              <Input {...integerInputProps('postProcessingConcurrency', 3, 1, 20)} />
              <p style={HELP_TEXT_STYLE}>Max concurrent calls</p>
            </div>
            <div style={{ flex: 1 }}>
              <label htmlFor="setting-postProcessingCount" style={FIELD_LABEL_STYLE}>
                Papers to Review
              </label>
              <Input {...integerInputProps('postProcessingCount', 50, 5, 200)} />
              <p style={HELP_TEXT_STYLE}>Top papers to post-process</p>
            </div>
          </>
        )}
      </div>
      {config.enableScorePostProcessing && (
        // Stage 3.5 has its own slot, which doesn't follow scoringModel: a
        // setup without the default's provider key must pick one here.
        <div style={{ marginTop: 'var(--aparture-space-3)' }}>
          <label htmlFor="setting-postProcessingModel" style={FIELD_LABEL_STYLE}>
            Review Model
          </label>
          <Select
            id="setting-postProcessingModel"
            value={config.postProcessingModel ?? config.scoringModel}
            onChange={(e) => {
              const postProcessingModel = e.target.value;
              setConfig((prev) => ({ ...prev, postProcessingModel }));
            }}
            disabled={processing.isRunning}
          >
            {AVAILABLE_MODELS.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name}
              </option>
            ))}
          </Select>
          <p style={HELP_TEXT_STYLE}>
            Runs the consistency review. Pick a model that your API keys cover.
          </p>
        </div>
      )}
      {config.enableScorePostProcessing && (
        <div
          style={{
            background: 'var(--aparture-bg)',
            borderRadius: '4px',
            padding: 'var(--aparture-space-2)',
            marginTop: 'var(--aparture-space-2)',
          }}
        >
          <p
            style={{
              fontFamily: 'var(--aparture-font-sans)',
              fontSize: 'var(--aparture-text-xs)',
              color: 'var(--aparture-mute)',
              margin: 0,
            }}
          >
            Post-processing reviews initial scores for consistency by comparing papers in batches.
            This helps correct scoring errors from complex research criteria.
          </p>
        </div>
      )}
    </div>
  );
}
