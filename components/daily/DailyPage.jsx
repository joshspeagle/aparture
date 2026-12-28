import { ChevronLeft, FileAudio } from 'lucide-react';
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

/**
 * A remark on the whole briefing, which the next ones take into account. The page has a
 * field for it, except one that was built from an older template.
 */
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
 * The page sends its state and its reactions as messages (page/template.html), and the
 * app answers with the state that it keeps and with its light or dark theme.
 */
export default function DailyPage({ run, view, act, error, onBack, theme }) {
  const frame = useRef(null);
  const hasSpoken = useRef(false);
  const silentTimer = useRef(null);
  const [isSilent, setIsSilent] = useState(false);
  const [hasNoComment, setHasNoComment] = useState(false);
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

  // The page follows the theme of the app, which can differ from the system's.
  const shownTheme = useRef(theme);
  useEffect(() => {
    shownTheme.current = theme;
    if (hasSpoken.current && theme) tell({ theme });
  }, [theme, tell]);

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
      if (data.aparture === 'page') {
        setHasNoComment(!data.comment);
        const theme = shownTheme.current;
        tell({ state: shown.current, ...(theme ? { theme } : {}) });
      }
      if (data.aparture === 'state') {
        shown.current = data.state;
        fromFrame.add(data.state);
        setState(() => data.state);
      }
      if (data.aparture === 'reactions') {
        const answer = await act({ action: 'react', text: data.text });
        // The page waits for a word, whatever came back.
        const saved = Array.isArray(answer?.unread) ? answer : null;
        tell({
          saved: saved !== null,
          // The words stay when they tell of a change to the profile or of a line that was not understood.
          done: saved !== null && saved.unread.length === 0 && !saved.edit,
          words: saved ? describeSaved(saved) : 'Not saved.',
        });
      }
    };
    window.addEventListener('message', receive);
    return () => {
      window.removeEventListener('message', receive);
      clearTimeout(silentTimer.current);
    };
  }, [act, tell, setState, fromFrame]);

  return (
    <div className="briefing">
      <div className="briefing-bar">
        <Button variant="ghost" onClick={onBack}>
          <ChevronLeft className="w-4 h-4" aria-hidden="true" /> All briefings
        </Button>
        <Button
          variant="ghost"
          onClick={() => setIsPodcast(!isPodcast)}
          aria-pressed={isPodcast}
          style={{
            marginLeft: 'auto',
            ...(isPodcast
              ? { background: 'var(--aparture-hover)', color: 'var(--aparture-ink)' }
              : {}),
          }}
        >
          <FileAudio className="w-4 h-4" aria-hidden="true" /> Podcast
        </Button>
      </div>
      {(isSilent || hasNoComment) && (
        <div className="briefing-bar">
          <Comment run={run} act={act} />
        </div>
      )}
      <Alert style={{ margin: 0 }}>{loadError ?? error}</Alert>
      {!isKept && (
        <Alert style={{ margin: 0 }}>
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
      <div className="briefing-view">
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
            className="briefing-frame"
            // Under the podcast it keeps its size. Without one, Chrome puts it back at its top.
            style={isPodcast ? { visibility: 'hidden' } : undefined}
          />
        )}
        {isPodcast && (
          <div className="briefing-podcast">
            <Podcast run={run} view={view} />
          </div>
        )}
      </div>
    </div>
  );
}
