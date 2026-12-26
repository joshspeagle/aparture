import { DEFAULT_STAGE_MODELS, getModel } from '../../../utils/models.js';
import ModelSelect from '../../ui/ModelSelect.jsx';

const MODEL_SLOTS = [
  {
    key: 'filterModel',
    id: 'setting-filterModel',
    label: 'Quick Filter Model',
    description:
      'Triages each paper as YES / MAYBE / NO based on your profile. Processes papers in small batches (configurable under Advanced Options) so even lightweight models work well here.',
    getValue: (config) => config.filterModel,
  },
  {
    key: 'scoringModel',
    id: 'setting-scoringModel',
    label: 'Abstract Scoring Model',
    description:
      'Reads each abstract and scores relevance 0–10 with a justification. This is where your profile has the most influence on paper ranking.',
    getValue: (config) => config.scoringModel,
  },
  {
    key: 'pdfModel',
    id: 'setting-pdfModel',
    label: 'Deep PDF Analysis Model',
    description:
      'Downloads and analyzes the full PDF for top-ranked papers. Produces detailed summaries, key findings, and methodology assessments. Benefits from a capable model.',
    getValue: (config) => config.pdfModel,
  },
  {
    key: 'quickSummaryModel',
    id: 'setting-quickSummaryModel',
    label: 'Quick-Summary Model (briefing prep)',
    description:
      'Shortens each full report to about 300 words for the card in the briefing. It does not depend on the briefing model, and lightweight models work well here.',
    getValue: (config) => config.quickSummaryModel ?? DEFAULT_STAGE_MODELS.quickSummaryModel,
  },
  {
    key: 'briefingModel',
    id: 'setting-briefingModel',
    label: 'Briefing Model (synthesis + suggest)',
    description:
      'Synthesizes the analyzed papers into a structured briefing, and also powers the Suggest Improvements flow on the Profile page.',
    getValue: (config) => config.briefingModel ?? config.pdfModel,
  },
];

function ModelSlotField({ slot, config, setConfig, disabled }) {
  const value = slot.getValue(config);

  return (
    <div>
      <label
        htmlFor={slot.id}
        style={{
          display: 'block',
          fontFamily: 'var(--aparture-font-sans)',
          fontSize: 'var(--aparture-text-xs)',
          fontWeight: 500,
          color: 'var(--aparture-mute)',
          marginBottom: 'var(--aparture-space-2)',
        }}
      >
        {slot.label}
      </label>
      <p
        style={{
          fontFamily: 'var(--aparture-font-sans)',
          fontSize: '12px',
          color: 'var(--aparture-mute)',
          margin: '0 0 8px 0',
          lineHeight: 1.5,
        }}
      >
        {slot.description}
      </p>
      <ModelSelect
        id={slot.id}
        value={value}
        onChange={(e) => setConfig((prev) => ({ ...prev, [slot.key]: e.target.value }))}
        disabled={disabled}
      />
      <div
        style={{
          marginTop: 'var(--aparture-space-2)',
          padding: 'var(--aparture-space-2)',
          background: 'var(--aparture-bg)',
          borderRadius: '4px',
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
          {getModel(value)?.description}
        </p>
      </div>
    </div>
  );
}

export default function ModelSelectionSection({ config, setConfig, processing }) {
  return (
    <>
      <p
        style={{
          display: 'block',
          fontFamily: 'var(--aparture-font-sans)',
          fontSize: 'var(--aparture-text-sm)',
          fontWeight: 500,
          color: 'var(--aparture-mute)',
          marginBottom: 'var(--aparture-space-2)',
        }}
      >
        AI Model Configuration
      </p>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(1, 1fr)',
          gap: 'var(--aparture-space-4)',
        }}
        className="md:grid-cols-3"
      >
        {MODEL_SLOTS.map((slot) => (
          <ModelSlotField
            key={slot.key}
            slot={slot}
            config={config}
            setConfig={setConfig}
            disabled={processing.isRunning}
          />
        ))}
      </div>

      <div
        style={{
          marginTop: 'var(--aparture-space-3)',
          padding: 'var(--aparture-space-3)',
          background: 'color-mix(in srgb, var(--aparture-accent) 8%, var(--aparture-surface))',
          border: '1px solid color-mix(in srgb, var(--aparture-accent) 25%, transparent)',
          borderRadius: '4px',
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
          <strong>Tip:</strong> The defaults use one Google model for every stage. To raise quality,
          change the briefing and PDF models first. To lower cost, change the filter and
          quick-summary models first.
        </p>
      </div>

      <div
        style={{
          marginTop: 'var(--aparture-space-4)',
          padding: 'var(--aparture-space-3)',
          background: 'var(--aparture-bg)',
          border: '1px solid var(--aparture-hairline)',
          borderRadius: '4px',
        }}
      >
        <p
          style={{
            fontFamily: 'var(--aparture-font-sans)',
            fontSize: 'var(--aparture-text-xs)',
            fontWeight: 500,
            color: 'var(--aparture-mute)',
            marginBottom: 'var(--aparture-space-2)',
          }}
        >
          Briefing hallucination check
        </p>
        <p
          style={{
            fontFamily: 'var(--aparture-font-sans)',
            fontSize: 'var(--aparture-text-xs)',
            color: 'var(--aparture-mute)',
            marginBottom: 'var(--aparture-space-3)',
          }}
        >
          After a briefing is generated, a second model call audits it for unsupported claims. If
          the check flags problems, the briefing is written a second time, depending on the two
          auto-retry options under Review &amp; confirmation.
        </p>
      </div>
    </>
  );
}
