import { useState } from 'react';
import { useBriefings, useDailyRuns, useRunView } from '../../hooks/useDailyRuns.js';
import Alert from '../ui/Alert.jsx';
import Button from '../ui/Button.jsx';
import Card from '../ui/Card.jsx';
import Checkbox from '../ui/Checkbox.jsx';
import Input from '../ui/Input.jsx';
import { cardStyle, headingStyle, linkStyle, quietStyle, textStyle } from '../ui/textStyles.js';
import DailyPage from './DailyPage.jsx';

const DEFAULT_LIMIT = '5';

const optionsStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--aparture-space-3)',
  marginBottom: 'var(--aparture-space-4)',
};
const STATES = {
  running: 'is running.',
  stopping: 'is stopping. The model calls that have started finish first.',
  chosen: 'has chosen its papers and waits for you.',
  empty: 'found no new papers.',
  stopped: 'is not finished.',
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
  if (error) return <Alert>{error}</Alert>;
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

function CurrentRun({ run, view, onAct, onRead, isBusy, canStart }) {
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
          disabled={isBusy || !canStart}
          style={{ marginTop: 'var(--aparture-space-3)' }}
        >
          Go on with this run
        </Button>
      )}
      {run.state === 'chosen' && (
        <PaperChoice run={run} view={view} onRead={onRead} disabled={isBusy || !canStart} />
      )}
    </Card>
  );
}

function Briefings({ briefings, onOpen }) {
  return (
    <Card style={cardStyle}>
      <h2 style={headingStyle}>Briefings</h2>
      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {briefings.map(({ run, headline, screened, spent }) => (
          <li key={run} style={{ marginBottom: 'var(--aparture-space-3)' }}>
            <button type="button" style={linkStyle} onClick={() => onOpen(run)}>
              {headline}
            </button>
            <p style={{ ...quietStyle, margin: 0 }}>
              {run}
              {screened !== null && `, ${screened} papers screened`}
              {spent !== null && `, $${spent.toFixed(2)}`}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** What the reader has to fill in before a first run. */
function Missing({ what, onOpen }) {
  const page = what === 'profile' ? 'Profile' : 'Settings';
  return (
    <p style={textStyle}>
      {what === 'profile'
        ? 'Write your profile first, because every paper is graded against it. '
        : 'Choose your arXiv categories first. '}
      <button
        type="button"
        style={linkStyle}
        onClick={() => onOpen(what === 'profile' ? 'profile' : 'settings')}
      >
        Open {page}
      </button>
      {what === 'profile' && (
        <>
          {' '}
          If you used Aparture before December 2026,{' '}
          <button type="button" style={linkStyle} onClick={() => onOpen('settings')}>
            copy your data in Settings
          </button>
          .
        </>
      )}
    </p>
  );
}

/** Starts a run of `aparture brief`, follows it, and shows every briefing in the memory folder. */
export default function DailyView({ onOpenView }) {
  const { runs, missing, error, clearError, act, view } = useDailyRuns();
  const [limit, setLimit] = useState(DEFAULT_LIMIT);
  const [latestOnly, setLatestOnly] = useState(false);
  const [wantsChoice, setWantsChoice] = useState(false);
  const [busyAction, setBusyAction] = useState(null);
  const [open, setOpen] = useState(null);
  const isBusy = busyAction !== null;
  const parsedLimit = Number(limit);
  const canStart = Number.isFinite(parsedLimit) && parsedLimit > 0;
  // The list loads once runs are read, and again only when a run finishes.
  const { briefings, error: listError } = useBriefings(
    view,
    runs ? runs.filter(({ state }) => state === 'finished').length : null
  );

  if (open) {
    const back = () => {
      clearError();
      setOpen(null);
    };
    return <DailyPage key={open} run={open} view={view} act={act} error={error} onBack={back} />;
  }

  const send = async (body) => {
    setBusyAction(body.action);
    await act({ limit: parsedLimit, ...body });
    setBusyAction(null);
  };
  const active = runs?.find(isActive);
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
          profile, reads the best papers in full, and writes the briefing. It calls the paid models
          of your provider.
        </p>
        {missing && <Missing what={missing} onOpen={onOpenView} />}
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
          disabled={!runs || missing || active || isBusy || !canStart}
        >
          {busyAction === 'start' ? 'Starting…' : 'Start a run'}
        </Button>
        <Alert>{error ?? listError}</Alert>
      </Card>

      {current?.map((run) => (
        <CurrentRun
          key={run.name}
          run={run}
          view={view}
          isBusy={isBusy || Boolean(active && active !== run)}
          canStart={canStart}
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

      {briefings.length > 0 && (
        <Briefings
          briefings={briefings}
          onOpen={(run) => {
            clearError();
            setOpen(run);
          }}
        />
      )}
    </div>
  );
}
