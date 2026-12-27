import { useCallback, useEffect, useRef, useState } from 'react';
import { useRunView } from '../../hooks/useDailyRuns.js';
import { useSharedStorage } from '../../hooks/useSharedStorage.js';
import { safeSetItem } from '../../lib/persistence/safeStorage.js';
import NotebookLMCard from '../notebooklm/NotebookLMCard.jsx';
import Alert from '../ui/Alert.jsx';
import Button from '../ui/Button.jsx';
import Input from '../ui/Input.jsx';
import { quietStyle } from '../ui/textStyles.js';

const SILENT_MS = 2000;

/** The reactions on one page, for `useSharedStorage`. */
const storeOf = (run, onSave) => {
  const key = `aparture-page-${run}`;
  const save = (state) => onSave(safeSetItem(key, JSON.stringify(state)));
  return { key, empty: null, load: (state) => state, save };
};

const describeSaved = ({ added, notNew, unread, edit }) =>
  [
    edit,
    added > 0 || notNew === 0 ? `Saved ${added}.` : 'These reactions were saved already.',
    unread.length > 0 && `Not understood: ${unread.join('; ')}`,
  ]
    .filter(Boolean)
    .join(' ');

/** A remark on the whole briefing, which the next ones take into account. */
function Comment({ run, act }) {
  const [text, setText] = useState('');
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const save = async (event) => {
    event.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    const words = text.replace(/\s+/g, ' ').trim();
    const start = `My reactions to the aparture briefing of ${run.slice(0, 10)}, run ${run}:`;
    try {
      if (!(await act({ action: 'react', text: `${start}\nnote: ${words}` }))) return;
      setText('');
      setIsSaved(true);
    } finally {
      setIsSaving(false);
    }
  };
  return (
    <form onSubmit={save} style={{ display: 'flex', gap: 'var(--aparture-space-2)', flex: 1 }}>
      <Input
        aria-label="Comment on this briefing"
        placeholder="Comment on this briefing"
        value={text}
        disabled={isSaving}
        onChange={(e) => {
          setText(e.target.value);
          setIsSaved(false);
        }}
      />
      <Button type="submit" disabled={isSaving || !text.trim()}>
        Save
      </Button>
      <span role="status" style={{ ...quietStyle, margin: 0, alignSelf: 'center' }}>
        {isSaved && 'Saved.'}
      </span>
    </form>
  );
}

function Podcast({ run, view }) {
  const { body, error } = useRunView(view, 'podcast', run);
  if (error) return <Alert>{error}</Alert>;
  return body ? <NotebookLMCard entry={body} /> : <p style={quietStyle}>Loading…</p>;
}

/**
 * The page of a finished run, in a frame that cannot reach the app or its password.
 * The page sends its state and its reactions as messages (page/template.html).
 */
export default function DailyPage({ run, view, act, error, onBack }) {
  const frame = useRef(null);
  const hasSpoken = useRef(false);
  const silentTimer = useRef(null);
  const [isSilent, setIsSilent] = useState(false);
  const [isKept, setIsKept] = useState(true);
  const [store] = useState(() => storeOf(run, setIsKept));
  const [state, setState] = useSharedStorage(store);
  const shown = useRef(state); // The state that the page in the frame has.
  const [fromFrame] = useState(() => new WeakSet()); // Every state that it sent.
  const [isPodcast, setIsPodcast] = useState(false);
  const { body, error: loadError } = useRunView(view, 'page', run);

  const tell = useCallback(
    (message) => frame.current?.contentWindow?.postMessage({ aparture: 'app', ...message }, '*'),
    []
  );

  // Another tab with the same page changed it.
  useEffect(() => {
    if (state === shown.current || (state && typeof state === 'object' && fromFrame.has(state))) {
      return;
    }
    shown.current = state;
    tell({ state });
  }, [state, tell, fromFrame]);

  useEffect(() => {
    const receive = async ({ source, data }) => {
      if (!frame.current || source !== frame.current.contentWindow) return;
      if (!['page', 'state', 'reactions'].includes(data?.aparture)) return;
      if (data.aparture === 'state' && (!data.state || typeof data.state !== 'object')) return;
      hasSpoken.current = true;
      clearTimeout(silentTimer.current);
      setIsSilent(false);
      if (data.aparture === 'page') tell({ state: shown.current });
      if (data.aparture === 'state') {
        shown.current = data.state;
        fromFrame.add(data.state);
        setState(() => data.state);
      }
      if (data.aparture === 'reactions') {
        const saved = await act({ action: 'react', text: data.text });
        tell({ saved: Boolean(saved), words: saved ? describeSaved(saved) : 'Not saved.' });
      }
    };
    window.addEventListener('message', receive);
    return () => {
      window.removeEventListener('message', receive);
      clearTimeout(silentTimer.current);
    };
  }, [act, tell, setState, fromFrame]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 80px)' }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 'var(--aparture-space-2)',
          marginBottom: 'var(--aparture-space-3)',
        }}
      >
        <Button onClick={onBack}>All briefings</Button>
        <Button onClick={() => setIsPodcast(!isPodcast)} aria-pressed={isPodcast}>
          Podcast
        </Button>
        <Comment run={run} act={act} />
      </div>
      <Alert>{loadError ?? error}</Alert>
      {!isKept && (
        <Alert>
          Your browser&apos;s storage is full. Save your reactions before you leave this page, or
          they will be lost.
        </Alert>
      )}
      {isSilent && (
        <p role="status">
          This page was made from another template, so it cannot save your reactions here.
          {body?.file && (
            <>
              {' '}
              Open <code>{body.file}</code> in your browser to copy them.
            </>
          )}
        </p>
      )}
      {isPodcast && (
        <div style={{ overflowY: 'auto', flex: 1 }}>
          <Podcast run={run} view={view} />
        </div>
      )}
      {body && (
        <iframe
          ref={frame}
          title={`Briefing of ${run}`}
          srcDoc={body.html}
          onLoad={() => {
            clearTimeout(silentTimer.current);
            silentTimer.current = setTimeout(() => setIsSilent(!hasSpoken.current), SILENT_MS);
          }}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          style={{
            // Hidden and not taken out, because a new frame would start at the top again.
            display: isPodcast ? 'none' : 'block',
            flex: 1,
            width: '100%',
            border: '1px solid var(--aparture-hairline)',
          }}
        />
      )}
    </div>
  );
}
