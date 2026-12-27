import { useRef, useState } from 'react';
import { useMemory } from '../../hooks/useMemory.js';
import { readOldBrowserData } from '../../lib/oldBrowserData.js';
import { MAX_NOTES_PER_SCOPE } from '../../lib/profile/editorialNotes.js';
import { useAppStore } from '../../stores/appStore.js';
import Alert from '../ui/Alert.jsx';
import Button from '../ui/Button.jsx';
import Card from '../ui/Card.jsx';
import PageAlert from '../ui/PageAlert.jsx';
import Select from '../ui/Select.jsx';
import TextArea from '../ui/TextArea.jsx';
import { cardStyle, headingStyle, quietStyle } from '../ui/textStyles.js';
import StarterTemplates from './StarterTemplates.jsx';

const rowStyle = { display: 'flex', gap: 'var(--aparture-space-3)', alignItems: 'center' };

/** One file of the memory folder in an editor, with what is typed kept until it is saved. */
function FileEditor({ file, label, saved, rows, disabled, onSave }) {
  const draft = useAppStore((s) => s.drafts[file]);
  const setDraft = useAppStore((s) => s.setDraft);
  const [isSaved, setIsSaved] = useState(false);
  const text = draft?.text ?? saved;
  const isChanged = text.trim() !== saved.trim();

  const change = (next) => {
    setIsSaved(false);
    // The text that the reader started from, which another program can change meanwhile.
    setDraft(file, { ...draft, text: next, before: draft?.before ?? saved, isPicked: false });
  };
  const save = async () => {
    const isDone = await onSave({ file, text, before: draft?.before ?? saved });
    if (!isDone) return;
    setDraft(file, undefined);
    setIsSaved(true);
  };
  return (
    <>
      <TextArea
        aria-label={label}
        rows={rows}
        value={text}
        onChange={(e) => change(e.target.value)}
        disabled={disabled}
        style={{ marginBottom: 'var(--aparture-space-3)' }}
      />
      <div style={rowStyle}>
        <Button variant="primary" onClick={save} disabled={disabled || !isChanged}>
          Save
        </Button>
        {draft && (
          <Button onClick={() => setDraft(file, undefined)} disabled={disabled}>
            Undo changes
          </Button>
        )}
        <span role="status" style={{ ...quietStyle, margin: 0 }}>
          {isSaved && 'Saved.'}
        </span>
      </div>
    </>
  );
}

/** Puts an earlier profile into the editor, from the folder or from an old browser copy. */
function EarlierProfiles({ history, readEarlier, onPick, isEditing, isBusy }) {
  const [inBrowser] = useState(() => readOldBrowserData()?.profiles ?? []);
  const [picked, setPicked] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const loadingRef = useRef(false);
  const [error, setError] = useState(null);
  if (history.length + inBrowser.length === 0) return null;
  const disabled = isBusy || isEditing || isLoading; // It would replace what the reader has typed.

  const open = async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setError(null);
    setIsLoading(true);
    const beforePick = useAppStore.getState().drafts['profile.md'];
    const [kind, name] = [picked.slice(0, 1), picked.slice(1)];
    try {
      const text = kind === 'f' ? await readEarlier(name) : inBrowser[name].text;
      if (useAppStore.getState().drafts['profile.md'] === beforePick) onPick(text);
    } catch (err) {
      setError(err.message);
    } finally {
      loadingRef.current = false;
      setIsLoading(false);
    }
  };
  return (
    <div style={{ marginTop: 'var(--aparture-space-6)' }}>
      <label style={quietStyle}>
        Earlier profiles{isEditing && '. Save or undo your changes first'}
        <Select value={picked} onChange={(e) => setPicked(e.target.value)} disabled={disabled}>
          <option value="">Choose one</option>
          {history.map((name) => (
            <option key={`f${name}`} value={`f${name}`}>
              Until {name}
            </option>
          ))}
          {inBrowser.map(({ name }, i) => (
            <option key={`b${i}`} value={`b${i}`}>
              {name} in this browser
            </option>
          ))}
        </Select>
      </label>
      <Button
        onClick={open}
        disabled={disabled || !picked}
        style={{ marginTop: 'var(--aparture-space-3)' }}
      >
        Put it into the editor
      </Button>
      <Alert>{error}</Alert>
    </div>
  );
}

/** The reader's profile and rules, in the memory folder that the agent skill shares. */
export default function ProfileView() {
  const { memory, error, isBusy, act, readEarlier } = useMemory();
  const draft = useAppStore((s) => s.drafts['profile.md']);
  const setDraft = useAppStore((s) => s.setDraft);
  const templateCategories = draft?.templateCategories ?? null;

  if (!memory) {
    return (
      <div className="config-surface">
        {error ? <Alert>{error}</Alert> : <p style={quietStyle}>Loading…</p>}
      </div>
    );
  }
  // `isPicked` marks a text that the reader has not changed, so that another can replace it.
  const fill = (text, categories = null) =>
    setDraft('profile.md', {
      text,
      before: draft?.before ?? memory.profile,
      isPicked: true,
      ...(categories ? { templateCategories: categories } : {}),
    });
  const saveProfile = async (body) => {
    if (!(await act({ action: 'save', ...body }))) return false;
    // A template comes with the categories of its field.
    if (templateCategories && memory.settings.categories.length === 0) {
      await act({ action: 'settings', categories: templateCategories });
    }
    return true; // The profile is saved, whatever became of the categories.
  };
  return (
    <div className="config-surface">
      <PageAlert>{error}</PageAlert>
      <Card style={cardStyle}>
        <h2 style={headingStyle}>Profile</h2>
        <p style={quietStyle}>
          Say what you work on, what you follow outside your own work, and what to leave out. One to
          four paragraphs in your own words are enough. Every paper is graded against this text, and
          an earlier version is kept each time you save.
        </p>
        {!memory.profile.trim() && !draft && (
          <StarterTemplates onPick={(picked) => fill(picked.profileText, picked.categories)} />
        )}
        {templateCategories && draft && memory.settings.categories.length === 0 && (
          <p style={quietStyle}>
            Saving also sets your arXiv categories to {templateCategories.join(', ')}. You can
            change them in Settings.
          </p>
        )}
        <FileEditor
          file="profile.md"
          label="Your profile"
          rows={18}
          saved={memory.profile}
          disabled={isBusy}
          onSave={saveProfile}
        />
        <EarlierProfiles
          history={memory.history}
          readEarlier={readEarlier}
          onPick={fill}
          isEditing={Boolean(draft && !draft.isPicked && draft.text !== memory.profile)}
          isBusy={isBusy}
        />
      </Card>
      <Card style={cardStyle}>
        <h2 style={headingStyle}>Rules</h2>
        <p style={quietStyle}>
          Rules say how papers are chosen, how the briefing is written, and how an episode sounds.
          Put each rule under its heading, on a line of its own that starts with a hyphen. A heading
          takes at most {MAX_NOTES_PER_SCOPE} rules. Where a rule conflicts with your profile, the
          profile wins. When your reactions show a pattern, a briefing proposes a rule, and you
          accept or decline it on that page.
        </p>
        <FileEditor
          file="learned.md"
          label="Your rules"
          rows={12}
          saved={memory.learned}
          disabled={isBusy}
          onSave={(body) => act({ action: 'save', ...body })}
        />
      </Card>
    </div>
  );
}
