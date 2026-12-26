import { useState } from 'react';
import Checkbox from '../../ui/Checkbox.jsx';
import Input from '../../ui/Input.jsx';
import {
  integerInputPropsFor,
  SECTION_TITLE_STYLE,
  FIELD_LABEL_STYLE,
  HELP_TEXT_STYLE,
} from '../shared.js';

// "3, 7, 14" as sorted day counts, or null when a part is not a day count.
function parseLookback(text) {
  const parts = text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.every((s) => /^\d+$/.test(s) && s >= 1 && s <= 365)) return null;
  return [...new Set(parts.map(Number))].sort((a, b) => a - b);
}

export default function ArxivFetchingSection({ config, setConfig, processing }) {
  const integerInputProps = integerInputPropsFor({ config, setConfig, processing });
  const savedLookback = (config.lookbackExtensions ?? [3, 7, 14]).join(', ');
  // What the reader has typed and the settings do not hold yet; null otherwise.
  const [lookbackText, setLookbackText] = useState(null);
  const lookbackDays = parseLookback(lookbackText ?? savedLookback);
  const lookbackInvalid = lookbackDays === null;
  return (
    <div
      style={{
        marginTop: 'var(--aparture-space-4)',
        paddingTop: 'var(--aparture-space-4)',
        borderTop: '1px solid var(--aparture-hairline)',
      }}
    >
      <p style={SECTION_TITLE_STYLE}>ArXiv Fetching</p>
      <div style={{ marginBottom: 'var(--aparture-space-3)' }}>
        <label id="setting-arxivIngestion-label" style={FIELD_LABEL_STYLE}>
          Ingestion Mode
        </label>
        <div
          role="radiogroup"
          aria-labelledby="setting-arxivIngestion-label"
          style={{
            display: 'inline-flex',
            border: '1px solid var(--aparture-hairline)',
            borderRadius: '6px',
            overflow: 'hidden',
          }}
        >
          {[
            { value: 'auto', label: 'Auto (recommended)' },
            { value: 'oai-only', label: 'OAI-PMH only' },
            { value: 'atom-only', label: 'Atom only' },
          ].map((opt, idx) => {
            const selected = (config.arxivIngestion ?? 'auto') === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setConfig((prev) => ({ ...prev, arxivIngestion: opt.value }))}
                disabled={processing.isRunning}
                style={{
                  padding: '6px 12px',
                  background: selected ? 'var(--aparture-accent)' : 'var(--aparture-bg)',
                  color: selected ? '#fff' : 'var(--aparture-ink)',
                  border: 'none',
                  borderLeft: idx === 0 ? 'none' : '1px solid var(--aparture-hairline)',
                  cursor: processing.isRunning ? 'not-allowed' : 'pointer',
                  fontFamily: 'var(--aparture-font-sans)',
                  fontSize: 'var(--aparture-text-sm)',
                  fontWeight: selected ? 600 : 400,
                  opacity: processing.isRunning ? 0.6 : 1,
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        <p style={HELP_TEXT_STYLE}>
          Auto fetches from arXiv&apos;s OAI-PMH service and falls back to its Atom API on failure.
          The other options are for debugging.
        </p>
      </div>
      <div style={{ marginBottom: 'var(--aparture-space-3)' }}>
        <label id="setting-arxivWindowSemantics-label" style={FIELD_LABEL_STYLE}>
          Paper Versions
        </label>
        <div
          role="radiogroup"
          aria-labelledby="setting-arxivWindowSemantics-label"
          style={{
            display: 'inline-flex',
            border: '1px solid var(--aparture-hairline)',
            borderRadius: '6px',
            overflow: 'hidden',
          }}
        >
          {[
            { value: 'submitted-only', label: 'Submitted only' },
            { value: 'submitted-or-updated', label: 'Include updates' },
          ].map((opt, idx) => {
            const selected = (config.arxivWindowSemantics ?? 'submitted-only') === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setConfig((prev) => ({ ...prev, arxivWindowSemantics: opt.value }))}
                disabled={processing.isRunning}
                style={{
                  padding: '6px 12px',
                  background: selected ? 'var(--aparture-accent)' : 'var(--aparture-bg)',
                  color: selected ? '#fff' : 'var(--aparture-ink)',
                  border: 'none',
                  borderLeft: idx === 0 ? 'none' : '1px solid var(--aparture-hairline)',
                  cursor: processing.isRunning ? 'not-allowed' : 'pointer',
                  fontFamily: 'var(--aparture-font-sans)',
                  fontSize: 'var(--aparture-text-sm)',
                  fontWeight: selected ? 600 : 400,
                  opacity: processing.isRunning ? 0.6 : 1,
                }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        <p style={HELP_TEXT_STYLE}>
          Submitted only keeps papers that arXiv announces for the first time. Include updates also
          keeps new versions of older papers.
        </p>
      </div>
      <div
        className="settings-field-row"
        style={{ display: 'flex', gap: 'var(--aparture-space-4)' }}
      >
        <div style={{ flex: 1 }}>
          <label htmlFor="setting-minPapersPerSubcategory" style={FIELD_LABEL_STYLE}>
            Min Papers Per Subcategory
          </label>
          <Input {...integerInputProps('minPapersPerSubcategory', 5, 0, 100)} />
          <p style={HELP_TEXT_STYLE}>
            A category with fewer new papers is filled up with older ones
          </p>
        </div>
        <div style={{ flex: 1 }}>
          <label htmlFor="setting-lookbackExtensions" style={FIELD_LABEL_STYLE}>
            Fill-Up Lookback (Days)
          </label>
          <Input
            id="setting-lookbackExtensions"
            type="text"
            value={lookbackText ?? savedLookback}
            onChange={(e) => setLookbackText(e.target.value)}
            onBlur={() => {
              if (lookbackText === null || lookbackInvalid) return;
              setConfig((prev) => ({ ...prev, lookbackExtensions: lookbackDays }));
              setLookbackText(null);
            }}
            aria-invalid={lookbackInvalid}
            aria-describedby="setting-lookbackExtensions-help"
            disabled={processing.isRunning}
          />
          <p id="setting-lookbackExtensions-help" style={HELP_TEXT_STYLE}>
            Comma-separated days for staged fill-ups. Leave it empty to turn fill-ups off.
          </p>
          {lookbackInvalid && (
            <p role="alert" style={{ ...HELP_TEXT_STYLE, color: 'var(--aparture-danger-text)' }}>
              Enter whole numbers from 1 to 365, separated by commas. The saved value is{' '}
              {savedLookback || 'empty'}.
            </p>
          )}
        </div>
        <div style={{ flex: 1 }}>
          <label htmlFor="setting-arxivCacheTtlMinutes" style={FIELD_LABEL_STYLE}>
            Cache TTL (minutes)
          </label>
          <Input {...integerInputProps('arxivCacheTtlMinutes', 60, 0, 4320)} />
          <p style={HELP_TEXT_STYLE}>How long arXiv responses are reused (0 turns the cache off)</p>
        </div>
      </div>
      <div style={{ marginTop: 'var(--aparture-space-3)' }}>
        <Checkbox
          label="Remove duplicate papers"
          description="Skip papers from runs of the last 90 days whose briefing was saved. When off, duplicates are kept but visibly marked."
          checked={config.removeDuplicates ?? true}
          onChange={(e) => setConfig((prev) => ({ ...prev, removeDuplicates: e.target.checked }))}
          disabled={processing.isRunning}
        />
      </div>
    </div>
  );
}
