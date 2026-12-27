import { useState } from 'react';
import { useMemory } from '../../hooks/useMemory.js';
import { getModel } from '../../utils/models.js';
import { countOf } from '../../lib/countOf.js';
import Button from '../ui/Button.jsx';
import Card from '../ui/Card.jsx';
import Input from '../ui/Input.jsx';
import ModelSelect from '../ui/ModelSelect.jsx';
import PageAlert from '../ui/PageAlert.jsx';
import { cardStyle, headingStyle, quietStyle, textStyle } from '../ui/textStyles.js';
import CategoriesPicker from './CategoriesPicker.jsx';
import OldDataCard from './OldDataCard.jsx';
import SetupCheck from './SetupCheck.jsx';

const STEPS = [
  [
    'grading',
    'Grading',
    'Grades every abstract for its fit to your profile and the strength of the work.',
  ],
  ['ranking', 'Ranking', 'Puts the best papers in order and picks the ones to read in full.'],
  [
    'reading',
    'Reading',
    'Reads each chosen paper in full and takes notes. A cheaper model saves the most here.',
  ],
  ['writing', 'Writing', 'Writes the briefing from the notes, and corrects it.'],
  [
    'checking',
    'Checking',
    'Compares the briefing with its sources. Another model than the writer’s finds more.',
  ],
];

/** The number of papers to read in full. It is saved when the reader leaves the field. */
function FullReads({ value, onSave, disabled }) {
  const [typed, setTyped] = useState(null);
  const leave = () => {
    const number = Math.round(Number(typed));
    if (typed !== null && Number.isSafeInteger(number) && number > 0 && number !== value) {
      onSave(number);
    }
    setTyped(null);
  };
  return (
    <label style={{ ...textStyle, display: 'block' }}>
      Papers to read in full, at most
      <Input
        type="number"
        min="1"
        value={typed ?? value}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={leave}
        disabled={disabled}
        style={{ width: '7em', display: 'block', marginTop: 'var(--aparture-space-1)' }}
      />
    </label>
  );
}

function describeFolder({ exists, isNamed, runs, newestRun, reactions }) {
  if (!exists && isNamed) return 'is missing. Connect its drive, or name its new place below.';
  if (!exists) return 'does not exist yet. Saving your profile or a setting makes it.';
  const newest = newestRun ? `, the newest from ${newestRun},` : '';
  return `holds ${countOf(runs, 'run')}${newest} and ${countOf(reactions, 'reaction')}.`;
}

/** The place of the memory folder, which the app and the agent skill share. */
function MemoryPlace({ memory, act, isBusy }) {
  const [typed, setTyped] = useState(null);
  const value = typed ?? memory.dir;
  const folder = value.trim();
  const use = async () => {
    if (await act({ action: 'place', folder })) setTyped(null);
  };
  return (
    <>
      <p style={quietStyle}>
        {memory.isFixed
          ? 'APARTURE_MEMORY_DIR in .env.local names this folder. The button tells the agent skill to use it too.'
          : 'The app and the agent skill on this computer use the folder that you name here. It has to exist already.'}
      </p>
      <label style={{ ...textStyle, display: 'block' }}>
        Place of the folder
        <Input
          value={value}
          onChange={(e) => setTyped(e.target.value)}
          disabled={isBusy || memory.isFixed}
          style={{ display: 'block', marginTop: 'var(--aparture-space-1)' }}
        />
      </label>
      <Button
        onClick={use}
        disabled={isBusy || !folder || (memory.isNamed && folder === memory.dir)}
        style={{ margin: 'var(--aparture-space-2) 0 var(--aparture-space-4)' }}
      >
        Use this folder in the app and the skill
      </Button>
    </>
  );
}

/** The settings in the memory folder. Each change is saved at once. */
export default function SettingsView({ onLogout }) {
  const { memory, error, isBusy, act } = useMemory();
  if (!memory) {
    return (
      <div className="config-surface">
        <PageAlert>{error}</PageAlert>
        {error ? (
          <Card style={cardStyle}>
            <MemoryPlace memory={{ dir: '' }} act={act} isBusy={isBusy} />
          </Card>
        ) : (
          <p style={quietStyle}>Loading…</p>
        )}
      </div>
    );
  }
  const { settings, defaults, modelProblem } = memory;
  const save = (change) => act({ action: 'settings', ...change });
  const nameOf = (model) => getModel(model)?.name ?? model;

  return (
    <div className="config-surface">
      <PageAlert>{error}</PageAlert>
      <Card style={cardStyle}>
        <h2 style={headingStyle}>Papers</h2>
        <p style={quietStyle}>
          Every new paper of these arXiv categories is graded. Changes on this page are saved at
          once, and the next run uses them.
        </p>
        <CategoriesPicker
          value={settings.categories}
          onChange={(categories) => save({ categories })}
          disabled={isBusy}
        />
        <div style={{ marginTop: 'var(--aparture-space-4)' }}>
          <FullReads
            value={settings.fullReads}
            onSave={(fullReads) => save({ fullReads })}
            disabled={isBusy}
          />
        </div>
      </Card>

      <Card style={cardStyle}>
        <h2 style={headingStyle}>Models</h2>
        <p style={quietStyle}>
          {modelProblem ??
            'By default, every step uses a model of the first provider that has a key in .env.local.'}
        </p>
        {STEPS.map(([step, label, what]) => (
          <label key={step} style={{ ...textStyle, display: 'block' }}>
            {label}
            <span style={{ ...quietStyle, display: 'block', margin: 0 }}>{what}</span>
            <ModelSelect
              value={settings.models[step] ?? ''}
              emptyLabel={defaults[step] ? `Default (${nameOf(defaults[step])})` : 'Default'}
              onChange={(e) => save({ models: { [step]: e.target.value } })}
              disabled={isBusy}
            />
          </label>
        ))}
        <SetupCheck models={{ ...defaults, ...settings.models }} />
      </Card>

      <OldDataCard memory={memory} act={act} isBusy={isBusy} />

      <Card style={cardStyle}>
        <h2 style={headingStyle}>Memory folder</h2>
        <p style={{ ...textStyle, overflowWrap: 'anywhere' }}>
          <code>{memory.dir}</code> {describeFolder(memory)}
        </p>
        <p style={quietStyle}>
          Back it up to keep your profile, your reactions and your briefings.
        </p>
        <MemoryPlace memory={memory} act={act} isBusy={isBusy} />
        <Button onClick={onLogout}>Log out</Button>
      </Card>
    </div>
  );
}
