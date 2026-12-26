import { useCallback, useEffect, useRef, useState } from 'react';
import { useRunView } from '../../hooks/useDailyRuns.js';
import { useSharedStorage } from '../../hooks/useSharedStorage.js';
import { safeSetItem } from '../../lib/persistence/safeStorage.js';
import Button from '../ui/Button.jsx';

const SILENT_MS = 2000;

/** The reactions on one page, for `useSharedStorage`. */
const storeOf = (run, onSave) => {
  const key = `aparture-page-${run}`;
  const save = (state) => onSave(safeSetItem(key, JSON.stringify(state)));
  return { key, empty: null, load: (state) => state, save };
};

const describeSaved = ({ added, notNew, unread }) =>
  [
    added > 0 || notNew === 0 ? `Saved ${added}.` : 'These reactions were saved already.',
    unread.length > 0 && `Not understood: ${unread.join('; ')}`,
  ]
    .filter(Boolean)
    .join(' ');

/**
 * The page of a finished run, in a frame that cannot reach the app or its password.
 * The page sends its state and its reactions as messages (page/template.html).
 */
export default function DailyPage({ run, view, act, error, onBack }) {
  const frame = useRef(null);
  const hasSpoken = useRef(false);
  const [isSilent, setIsSilent] = useState(false);
  const [isKept, setIsKept] = useState(true);
  const [store] = useState(() => storeOf(run.run, setIsKept));
  const [state, setState] = useSharedStorage(store);
  const shown = useRef(state); // The state that the page in the frame has.
  const [fromFrame] = useState(() => new WeakSet()); // Every state that it sent.
  const { body, error: loadError } = useRunView(view, 'page', run.name);

  const tell = useCallback(
    (message) => frame.current?.contentWindow.postMessage({ aparture: 'app', ...message }, '*'),
    []
  );

  // Another tab with the same page changed it.
  useEffect(() => {
    if (state === shown.current || fromFrame.has(state)) return;
    shown.current = state;
    tell({ state });
  }, [state, tell, fromFrame]);

  useEffect(() => {
    const receive = async ({ source, data }) => {
      if (!frame.current || source !== frame.current.contentWindow) return;
      hasSpoken.current = true;
      if (data?.aparture === 'page') tell({ state: shown.current });
      if (data?.aparture === 'state') {
        shown.current = data.state;
        fromFrame.add(data.state);
        setState(() => data.state);
      }
      if (data?.aparture === 'reactions') {
        const saved = await act({ action: 'react', text: data.text });
        tell({ saved: Boolean(saved), words: saved ? describeSaved(saved) : 'Not saved.' });
      }
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [act, tell, setState, fromFrame]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 80px)' }}>
      <div style={{ marginBottom: 'var(--aparture-space-3)' }}>
        <Button onClick={onBack}>All briefings</Button>
      </div>
      {(loadError ?? error) && <p role="alert">{loadError ?? error}</p>}
      {!isKept && (
        <p role="alert">
          Your browser&apos;s storage is full. Save your reactions before you leave this page, or
          they will be lost.
        </p>
      )}
      {isSilent && (
        <p role="status">
          This page was made from another template, so it cannot save your reactions here. Open{' '}
          <code>{run.file}</code> in your browser to copy them.
        </p>
      )}
      {body && (
        <iframe
          ref={frame}
          title={`Briefing of ${run.run}`}
          srcDoc={body.html}
          onLoad={() => setTimeout(() => setIsSilent(!hasSpoken.current), SILENT_MS)}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          style={{ flex: 1, width: '100%', border: '1px solid var(--aparture-hairline)' }}
        />
      )}
    </div>
  );
}
