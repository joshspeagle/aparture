import { useState } from 'react';
import { useDailyRuns, useRunView } from '../../hooks/useDailyRuns.js';
import Button from '../ui/Button.jsx';
import Card from '../ui/Card.jsx';
import Checkbox from '../ui/Checkbox.jsx';
import Input from '../ui/Input.jsx';
import DailyPage from './DailyPage.jsx';

const DEFAULT_LIMIT = '5';

const textStyle = {
  fontFamily: 'var(--aparture-font-sans)',
  fontSize: 'var(--aparture-text-sm)',
  lineHeight: 1.6,
  color: 'var(--aparture-ink)',
  margin: '0 0 var(--aparture-space-3) 0',
};
const quietStyle = { ...textStyle, color: 'var(--aparture-mute)' };
const headingStyle = {
  ...textStyle,
  fontSize: 'var(--aparture-text-xl)',
  fontWeight: 600,
};
const cardStyle = { borderRadius: '8px', marginBottom: 'var(--aparture-space-6)' };
const optionsStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--aparture-space-3)',
  marginBottom: 'var(--aparture-space-4)',
};
const linkStyle = {
  ...textStyle,
  margin: 0,
  padding: 0,
  border: 0,
  background: 'none',
  textAlign: 'left',
  textDecoration: 'underline',
  cursor: 'pointer',
};

const STATES = {
  running: 'is running.',
  stopping: 'is stopping. The model calls that have started finish first.',
  chosen: 'has chosen its papers and waits for you.',
  empty: 'found no new papers.',
  stopped: 'stopped.',
};

const isActive = ({ state }) => state === 'running' || state === 'stopping';

/** The ranked papers, with a box for each one to read in full. */
function PaperChoice({ run, view, onRead, disabled }) {
  const { body, error } = useRunView(view, 'choice', run.name);
  const [marks, setMarks] = useState({}); // What the reader changed, by paper id.

  const papers = (body?.papers ?? []).map((paper) => ({
    ...paper,
    isChosen: marks[paper.id] ?? paper.isChosen,
  }));
  const chosen = papers.filter((paper) => paper.isChosen).map(({ id }) => id);
  if (error) return <p role="alert">{error}</p>;
  return (
    <>
      <p style={quietStyle}>
        {body?.papers.length === 0
          ? 'No paper fits your profile. The briefing will say so and list every grade.'
          : 'Mark the papers to read in full. The others can still appear in the briefing with a line from their abstract.'}
      </p>
      <ol style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {papers.map(({ id, title, fit, strength, reason, isChosen }) => (
          <li key={id} style={{ marginBottom: 'var(--aparture-space-3)' }}>
            <Checkbox
              label={title}
              description={`${id} · Fit ${fit.toFixed(1)}, strength ${strength.toFixed(1)}. ${reason}`}
              checked={isChosen}
              onChange={(e) => setMarks({ ...marks, [id]: e.target.checked })}
              disabled={disabled}
            />
          </li>
        ))}
      </ol>
      <Button variant="primary" onClick={() => onRead(chosen)} disabled={disabled || !body}>
        {chosen.length > 0 ? `Read ${chosen.length} and write the briefing` : 'Write the briefing'}
      </Button>
    </>
  );
}

function CurrentRun({ run, view, onAct, onRead, isBusy }) {
  return (
    <Card style={cardStyle}>
      <p style={textStyle} role="status">
        The run of {run.name} {STATES[run.state]} {run.message}
      </p>
      {run.state !== 'chosen' &&
        run.lines.map((line, i) => (
          <p key={i} style={{ ...quietStyle, margin: 0, overflowWrap: 'anywhere' }}>
            {line}
          </p>
        ))}
      {isActive(run) && (
        <>
          <p style={{ ...quietStyle, marginTop: 'var(--aparture-space-3)' }}>
            You can close this tab. A stopped run keeps its work, and you can go on with it later.
          </p>
          {run.state === 'stopping' && (
            <p style={{ ...quietStyle, overflowWrap: 'anywhere' }}>
              If nothing changes for several minutes, the run has ended without a trace. Remove the
              file <code>{run.lock}</code> then.
            </p>
          )}
          <Button onClick={() => onAct('stop')} disabled={isBusy || run.state === 'stopping'}>
            Stop
          </Button>
        </>
      )}
      {run.state === 'stopped' && (
        <Button
          variant="primary"
          onClick={() => onAct('start')}
          disabled={isBusy}
          style={{ marginTop: 'var(--aparture-space-3)' }}
        >
          Go on with this run
        </Button>
      )}
      {run.state === 'chosen' && (
        <PaperChoice run={run} view={view} onRead={onRead} disabled={isBusy} />
      )}
    </Card>
  );
}

function FinishedRuns({ runs, onOpen }) {
  return (
    <Card style={cardStyle}>
      <h2 style={headingStyle}>Briefings</h2>
      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {runs.map((run) => (
          <li key={run.name} style={{ marginBottom: 'var(--aparture-space-3)' }}>
            <button type="button" style={linkStyle} onClick={() => onOpen(run)}>
              {run.headline}
            </button>
            <p style={{ ...quietStyle, margin: 0 }}>
              {run.run}, ${run.spent.toFixed(2)}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Starts the daily briefing of `aparture brief`, follows it, and shows the finished pages. */
export default function DailyView({ onOpenSettings }) {
  const { runs, isReady, error, act, view } = useDailyRuns();
  const [limit, setLimit] = useState(DEFAULT_LIMIT);
  const [latestOnly, setLatestOnly] = useState(false);
  const [wantsChoice, setWantsChoice] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [open, setOpen] = useState(null);

  if (open) {
    const back = () => setOpen(null);
    return <DailyPage run={open} view={view} act={act} error={error} onBack={back} />;
  }

  const send = async (body) => {
    setIsBusy(true);
    await act({ limit: Number(limit), ...body });
    setIsBusy(false);
  };
  const active = runs?.find(isActive);
  const finished = runs?.filter(({ state }) => state === 'finished') ?? [];
  // A finished run has covered the papers of the runs before it.
  const current = runs?.filter(
    (run, i) =>
      isActive(run) ||
      (runs.slice(0, i + 1).every(({ state }) => state !== 'finished') &&
        (run.state !== 'empty' || i === 0))
  );

  return (
    <div className="config-surface">
      <Card style={cardStyle}>
        <h2 style={headingStyle}>Daily briefing</h2>
        <p style={quietStyle}>
          A run fetches the papers announced since the last one, grades every abstract against your
          profile, reads the best papers in full, and writes the briefing. It works from the memory
          folder that the agent skill shares, and calls the paid models of your provider.
        </p>
        {!isReady && (
          <p style={textStyle}>
            The memory folder holds no profile yet. Copy yours under{' '}
            <button type="button" style={linkStyle} onClick={onOpenSettings}>
              Memory folder in Settings
            </button>
            .
          </p>
        )}
        <label style={{ ...textStyle, display: 'block' }}>
          Spending limit for a run, in US dollars
          <Input
            type="number"
            min="0.5"
            step="0.5"
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            style={{ width: '7em', display: 'block', marginTop: 'var(--aparture-space-1)' }}
          />
        </label>
        <div style={optionsStyle}>
          <Checkbox
            label="Let me change the choice of papers"
            description="After grading, the run waits until you confirm which papers to read in full."
            checked={wantsChoice}
            onChange={(e) => setWantsChoice(e.target.checked)}
          />
          <Checkbox
            label="Cover the newest announcement alone"
            description="Without this, a run covers every announcement since the last run, up to 30 days back."
            checked={latestOnly}
            onChange={(e) => setLatestOnly(e.target.checked)}
          />
        </div>
        <Button
          variant="primary"
          onClick={() =>
            send({ action: 'start', command: wantsChoice ? 'choose' : 'brief', latestOnly })
          }
          disabled={!runs || !isReady || active || isBusy || !(Number(limit) > 0)}
        >
          {isBusy ? 'Starting…' : 'Start a run'}
        </Button>
        {error && (
          <p role="alert" style={{ ...textStyle, color: 'var(--aparture-danger-text)' }}>
            {error}
          </p>
        )}
      </Card>

      {current?.map((run) => (
        <CurrentRun
          key={run.name}
          run={run}
          view={view}
          isBusy={isBusy || Boolean(active && active !== run)}
          onAct={(action) =>
            send({
              action,
              name: run.name,
              command: run.goal === 'chosen' ? 'choose' : 'brief',
              latestOnly: run.latestOnly,
            })
          }
          onRead={(ids) => send({ action: 'read', name: run.name, ids })}
        />
      ))}

      {finished.length > 0 && <FinishedRuns runs={finished} onOpen={setOpen} />}
    </div>
  );
}
