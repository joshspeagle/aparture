import { MAX_NOTE_CHARS, MAX_NOTES_PER_SCOPE } from '../profile/editorialNotes.js';

/** Podcast notes from a request body, held to the notes' own bounds. */
export function cleanPodcastNotes(notes) {
  if (!Array.isArray(notes)) return [];
  return notes
    .filter((n) => typeof n === 'string' && n.trim())
    .slice(0, MAX_NOTES_PER_SCOPE)
    .map((n) => n.trim().slice(0, MAX_NOTE_CHARS));
}

/** The listener's notes as a prompt section; '' when there are none. */
export function renderListenerNotes(notes) {
  if (!notes?.length) return '';
  return `## The listener's notes

The listener asked for these in earlier episodes; follow them unless they conflict with the rules above.

${notes.map((n) => `- ${n}`).join('\n')}`;
}

/** The listener's research profile as prompt text. */
export function renderListenerProfile(profile) {
  const text = typeof profile === 'string' ? profile.trim() : '';
  return text || '(The listener has not written a research profile.)';
}
