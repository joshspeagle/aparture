import { useState } from 'react';
import { countOf } from '../../lib/countOf.js';
import { readOldBrowserData } from '../../lib/oldBrowserData.js';
import { MAX_NOTES_PER_SCOPE } from '../../lib/profile/editorialNotes.js';
import Button from '../ui/Button.jsx';
import Card from '../ui/Card.jsx';
import Checkbox from '../ui/Checkbox.jsx';
import { cardStyle, headingStyle, quietStyle, textStyle } from '../ui/textStyles.js';

const EMPTY = { profile: '', notes: [], events: [], categories: [], unsaved: [] };

const PROFILE_RESULT = {
  added: 'Your profile was copied.',
  replaced: 'Your profile was copied, and the earlier one is among the earlier profiles.',
  same: 'The folder already had this profile.',
  kept: 'The folder kept its own profile.',
};

function describeCopy({ profile, categories, notes, reactions, briefings }) {
  return [
    `Added ${countOf(briefings.added, 'briefing')}, ${countOf(reactions.added, 'reaction')} and ${countOf(notes.added, 'rule')}.`,
    categories && 'Your arXiv categories were copied.',
    briefings.unread.length > 0 && `These files could not be read: ${briefings.unread.join(', ')}.`,
    notes.leftOut > 0 &&
      `${countOf(notes.leftOut, 'rule')} did not fit, because a heading holds at most ${MAX_NOTES_PER_SCOPE}.`,
    PROFILE_RESULT[profile],
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Copies what the app before 2026-12 kept: the profile, notes and feedback of this
 * browser, and the briefings in reports/briefings.
 */
export default function OldDataCard({ memory, act, isBusy }) {
  const [old] = useState(readOldBrowserData);
  const [copied, setCopied] = useState(null);
  const [replaceProfile, setReplaceProfile] = useState(false);

  const copy = async () => {
    const { profile, notes, events, categories, unsaved } = old ?? EMPTY;
    const answer = await act({
      action: 'copy',
      profile,
      notes,
      events,
      categories,
      unsaved,
      replaceProfile,
    });
    if (!answer) return;
    setCopied(answer.copied);
    setReplaceProfile(false);
  };

  if (!old && memory.pastBriefings === 0 && !copied) return null;
  const inFolder = memory.profile.trim();
  const inBrowser = (old ?? EMPTY).profile.replace(/\r\n/g, '\n').trim();
  return (
    <Card style={cardStyle}>
      <h2 style={headingStyle}>From an earlier version</h2>
      <p style={quietStyle}>
        Before December 2026, Aparture kept your profile and feedback in this browser and the
        briefings in <code>reports/briefings</code>. Copy them here once, in the browser that you
        used. The originals stay where they are.
      </p>
      {inFolder && inBrowser && inFolder !== inBrowser && (
        <div style={{ marginBottom: 'var(--aparture-space-4)' }}>
          <Checkbox
            label="Replace the profile with the one from this browser"
            description="Yours moves to the earlier profiles."
            checked={replaceProfile}
            onChange={(e) => setReplaceProfile(e.target.checked)}
            disabled={isBusy}
          />
        </div>
      )}
      <Button onClick={copy} disabled={isBusy}>
        Copy to the memory folder
      </Button>
      <div role="status">
        {copied && (
          <p style={{ ...textStyle, marginTop: 'var(--aparture-space-3)' }}>
            {describeCopy(copied)}
          </p>
        )}
      </div>
    </Card>
  );
}
