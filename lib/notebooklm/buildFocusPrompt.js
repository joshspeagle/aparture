// Builds the per-run focus prompt the user pastes into Gemini Notebook's
// audio-customization textarea. Strategy-only — briefing.md,
// discussion-guide.md, and the per-paper reports are all uploaded as
// notebook sources, so we don't re-enumerate their content here. This
// file tells the notebook HOW to use those sources: depth, tone, pacing, and
// citation rules. The outline in discussion-guide.md has already chosen the
// papers, so this prompt sets no second rule for choosing them.

import { renderListenerNotes } from '../podcast/notes.js';
import { podcastLengthInfo, WORDS_PER_MINUTE } from './podcastLength.js';

export function buildFocusPrompt(length, { notes = [] } = {}) {
  const s = podcastLengthInfo(length);
  const notesBlock = renderListenerNotes(notes);
  // A concrete spoken-word budget, even though the notebook's own length
  // option stretches or compresses the final audio.
  const words = (m) => (m * WORDS_PER_MINUTE).toLocaleString('en-US');
  return `This podcast is an audio substitute for today's research briefing. The listener is a researcher who will flag papers to read later during a commute — every paper mention must include the title and arXiv ID clearly enough to write down.

Follow the structure in the discussion-guide.md source — it has the act breakdown, the must-cite papers per theme, and conversation prompts, and it may open with a line on what the listener works on. briefing.md gives you the narrative frame; the papers/ folder has per-paper depth to draw on.

## Length target

Target length: ${s.label}, about ${s.range}. At conversational pace (~${WORDS_PER_MINUTE} words/minute), that is roughly ${words(s.minMinutes)}–${words(s.maxMinutes)} words of spoken content total. Budget your word count accordingly. If the audio length setting stretches or compresses the final length, prioritize keeping the number of papers and depth intact — compress commentary, don't drop papers.

## What to skip (this is critical — it wastes minutes on short episodes)

- **No preamble.** Open on the substantive hook in the first sentence. Do NOT introduce yourselves, do NOT say "welcome back" or "today we're going to", do NOT preview the agenda. The listener subscribes and already knows what this is. The first words out of your mouths should be about the first paper or the first theme, not about the show.
- **No meta-narration.** Do not mention the outline, the discussion guide, the focus prompt, the briefing, or the sources you're drawing on. Do not read out a paper's score, or say what the listener starred, dismissed, or asked for. Do not announce what you will do — just do it. Do not reassure the listener that you will cite arXiv IDs or follow any format; just cite them.
- **No filler or stalling.** No "that's a great question", no "let me think about that", no repeating what the other host just said before responding. Keep the turns tight.

## Depth strategy

- Cover every act of the discussion guide, in its order
- Deep-dive on its must-cite papers, ${s.deepPace} each
- Give each of its notable mentions ${s.briefPace}
- DO NOT try to cover every paper: leave out any paper that the discussion guide doesn't name

## Tone

Expert-to-expert. Skip basic exposition. Lean into methodology, cross-paper tensions, and implications, for the listener's own work where you know it.

## Citation rules

- Always say paper titles AND arXiv IDs explicitly — e.g. "the authors of arXiv 24NN.NNNNN, titled '<exact title>', argue that..."
- Repeat the arXiv ID the first time you cite each paper so the listener can write it down
- Use [P#] notation only when quoting the discussion-guide source
- If a claim can't be verified against the sources, flag it rather than fabricating
${notesBlock && `\n${notesBlock}\n`}`;
}
