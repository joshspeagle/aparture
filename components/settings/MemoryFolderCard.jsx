import { useEffect, useState } from 'react';
import { encodePasswordHeader } from '../../lib/auth/passwordHeader.js';
import { MAX_NOTES_PER_SCOPE } from '../../lib/profile/editorialNotes.js';
import { BLANK_PROFILE_TEMPLATE } from '../../lib/profile/starterTemplates.js';
import { useAnalyzerStore } from '../../stores/analyzerStore.js';
import Button from '../ui/Button.jsx';
import Card from '../ui/Card.jsx';
import Checkbox from '../ui/Checkbox.jsx';

const textStyle = {
  fontFamily: 'var(--aparture-font-sans)',
  fontSize: 'var(--aparture-text-sm)',
  lineHeight: 1.6,
  color: 'var(--aparture-mute)',
  margin: '0 0 var(--aparture-space-4) 0',
};

const resultStyle = { ...textStyle, margin: 'var(--aparture-space-3) 0 0 0' };

const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;

const PROFILE_RESULT = {
  added: 'Your profile was copied.',
  replaced: 'Your profile was copied, and the earlier one is in profile-history.',
  same: 'The folder already had this profile.',
  kept: 'The folder kept its own profile.',
};

function describeCopy({ profile, notes, reactions }) {
  return [
    `Added ${count(reactions.added, 'reaction')} and ${count(notes.added, 'note')}.`,
    reactions.notNew > 0 && `${count(reactions.notNew, 'other reaction')} added nothing new.`,
    notes.leftOut > 0 &&
      `${count(notes.leftOut, 'note')} did not fit, because a heading in learned.md holds at most ${MAX_NOTES_PER_SCOPE}.`,
    PROFILE_RESULT[profile],
  ]
    .filter(Boolean)
    .join(' ');
}

function describeFolder({ exists, runs, newestRun, reactions }) {
  if (!exists) return 'does not exist yet. Copying makes it.';
  const newest = newestRun ? `, the newest from ${newestRun},` : '';
  return `holds ${count(runs, 'run')}${newest} and ${count(reactions, 'reaction')}.`;
}

async function requestFolder(options) {
  const res = await fetch('/api/memory', options);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body;
}

/**
 * Shows the memory folder that the agent skill uses, and copies this browser's
 * profile, editorial notes and feedback into it.
 */
export default function MemoryFolderCard({ profile, feedbackEvents, categories }) {
  const password = useAnalyzerStore((s) => s.password);
  const [folder, setFolder] = useState(null);
  const [copied, setCopied] = useState(null);
  const [error, setError] = useState(null);
  const [copying, setCopying] = useState(false);
  const [replaceProfile, setReplaceProfile] = useState(false);

  useEffect(() => {
    let cancelled = false;
    requestFolder({ headers: { 'x-aparture-password': encodePasswordHeader(password) } }).then(
      (body) => !cancelled && setFolder(body.folder),
      (err) => !cancelled && setError(err.message)
    );
    return () => {
      cancelled = true;
    };
  }, [password]);

  const handleCopy = async () => {
    setCopying(true);
    setError(null);
    setCopied(null);
    try {
      const body = await requestFolder({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password,
          profile: profile.content,
          replaceProfile,
          notes: profile.notes ?? [],
          events: feedbackEvents,
          categories,
        }),
      });
      setFolder(body.folder);
      setCopied(body.copied);
      setReplaceProfile(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setCopying(false);
    }
  };

  const content = profile.content.replace(/\r\n/g, '\n').trim();
  const inFolder = folder?.profile?.trim();
  const canReplace = inFolder && content && content !== BLANK_PROFILE_TEMPLATE;

  return (
    <Card style={{ borderRadius: '8px' }}>
      <h2
        style={{
          fontFamily: 'var(--aparture-font-sans)',
          fontSize: 'var(--aparture-text-xl)',
          fontWeight: 600,
          color: 'var(--aparture-ink)',
          margin: '0 0 var(--aparture-space-3) 0',
        }}
      >
        Memory folder
      </h2>
      <p style={textStyle}>
        The agent skill starts every briefing from this folder. Copying adds the profile, editorial
        notes, and feedback of this browser. The browser keeps its own copies, and you can copy
        again later.
      </p>
      {folder && (
        <p style={{ ...textStyle, color: 'var(--aparture-ink)', overflowWrap: 'anywhere' }}>
          <code>{folder.dir}</code> {describeFolder(folder)}
        </p>
      )}
      {canReplace && inFolder !== content && (
        <div style={{ marginBottom: 'var(--aparture-space-4)' }}>
          <Checkbox
            label="Replace the profile in the folder with this browser's"
            description="The folder holds a different profile, which then moves to profile-history."
            checked={replaceProfile}
            onChange={(e) => setReplaceProfile(e.target.checked)}
            disabled={copying}
          />
        </div>
      )}
      <Button onClick={handleCopy} disabled={!folder || copying}>
        {copying ? 'Copying…' : 'Copy to the folder'}
      </Button>
      <div role="status">{copied && <p style={resultStyle}>{describeCopy(copied)}</p>}</div>
      {error && (
        <p role="alert" style={{ ...resultStyle, color: 'var(--aparture-danger-text)' }}>
          {error}
        </p>
      )}
    </Card>
  );
}
