// Editorial notes: short lines about the reader's taste, learned from their
// feedback, kept beside the research profile rather than inside it. The
// profile stays in the reader's own words and says what they work on; a note
// says how the editor should judge or write ("Benchmark-only papers count as
// adjacent", "Lead with the result, then the method").
//
// Each note has a scope that decides which prompts see it, so a note about
// writing never shifts a score. The memory folder's learned.md holds them, one
// section per scope and one note per bullet.

/** The heading of each scope in learned.md. */
export const NOTE_LABELS = { selection: 'Selection', writing: 'Writing', podcast: 'Podcast' };
const NOTE_SCOPES = Object.keys(NOTE_LABELS);

// Enough for a reader's real preferences without crowding out the profile;
// at the cap a proposal has to merge or retire a note instead of adding one.
export const MAX_NOTES_PER_SCOPE = 12;
export const MAX_NOTE_CHARS = 280;

export const NOTES_HEADING =
  "Editorial notes, learned from the reader's feedback (where a note conflicts with the research profile, the profile wins):";

/** A note's text as it is stored: one line, cut at the limit. */
const cleanText = (text) =>
  typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE_CHARS) : '';

/** Drops malformed entries, and keeps the scope and text of the others. Never throws. */
function normalizeNotes(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((note) => ({ scope: note?.scope, text: cleanText(note?.text) }))
    .filter(({ scope, text }) => text && NOTE_SCOPES.includes(scope));
}

export function notesForScope(notes, scope) {
  return notes.filter((n) => n.scope === scope);
}

const headingOf = (line) => line.match(/^##\s+(.+?)\s*$/)?.[1].toLowerCase();
const bulletOf = (line) => line.match(/^\s*[-*]\s+(.+)$/)?.[1];

/**
 * Read learned.md back into notes. Bullets under an unknown heading, or
 * before any heading, count as selection notes: older learned.md files had
 * no sections, and taste about papers was what they held.
 */
export function parseLearnedMarkdown(md) {
  const byLabel = Object.fromEntries(NOTE_SCOPES.map((s) => [NOTE_LABELS[s].toLowerCase(), s]));
  let scope = 'selection';
  const notes = [];
  for (const line of String(md ?? '').split('\n')) {
    const heading = headingOf(line);
    if (heading) {
      scope = byLabel[heading] ?? 'selection';
      continue;
    }
    const text = bulletOf(line);
    if (text) notes.push({ text, scope });
  }
  return normalizeNotes(notes);
}

/**
 * Add editorial notes to the text of learned.md, each under the heading of its
 * scope. The rest of the text stays as the reader left it.
 *
 * @param {string} text
 * @param {object[]} notes
 * @returns {{ text: string, added: number, leftOut: number }}
 *   `leftOut` counts the notes that a full heading had no room for.
 */
export function addRules(text, notes) {
  const lines = text.trimEnd().split('\n');
  let added = 0;
  let leftOut = 0;
  for (const { scope, text: noteText } of normalizeNotes(notes)) {
    // The limit on a note's length can cut an emoji in half, which no file keeps.
    const rule = noteText.toWellFormed();
    const label = NOTE_LABELS[scope];
    let start = lines.findIndex((line) => headingOf(line) === label.toLowerCase());
    if (start === -1) start = lines.push('', `## ${label}`) - 1;
    let end = lines.findIndex((line, i) => i > start && /^##?\s/.test(line));
    if (end === -1) end = lines.length;
    while (lines[end - 1].trim() === '') end -= 1;

    const rules = lines
      .slice(start + 1, end)
      .map(bulletOf)
      .filter(Boolean);
    if (rules.some((other) => cleanText(other) === rule)) continue;
    if (rules.length >= MAX_NOTES_PER_SCOPE) {
      leftOut += 1;
      continue;
    }
    lines.splice(end, 0, ...(end === start + 1 ? ['', `- ${rule}`] : [`- ${rule}`]));
    added += 1;
  }
  return { text: added ? `${lines.join('\n').trimStart()}\n` : text, added, leftOut };
}
