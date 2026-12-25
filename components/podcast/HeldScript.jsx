import { heldReason } from '../../lib/podcast/episodeClient.js';
import Button from '../ui/Button.jsx';
import ScriptText from './ScriptText.jsx';

// A saved script that waits for the reader. It needs no papers any more, so
// it can also be voiced from an older briefing.
export default function HeldScript({ podcast, settings, disabled }) {
  const { held } = podcast;
  if (!held || podcast.busy) return null;
  return (
    <div className="podcast-held">
      <p role="status">
        <strong>
          {heldReason(held) ??
            'The script is ready, and its voices are not finished. Chapters already voiced are kept.'}
        </strong>
      </p>
      <details open={held.check?.verdict === 'YES'}>
        <summary>Read the script</summary>
        <ScriptText chapters={held.script.chapters} flaggedClaims={held.check?.flaggedClaims} />
      </details>
      <Button disabled={disabled} onClick={() => podcast.voiceHeld(settings)}>
        Voice this script
      </Button>
    </div>
  );
}
