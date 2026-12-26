import { describe, it, expect } from 'vitest';
import {
  MAX_NOTES_PER_SCOPE,
  MAX_NOTE_CHARS,
  addRules,
  notesForScope,
  parseLearnedMarkdown,
} from '../../../lib/profile/editorialNotes.js';

const LEARNED = `# Learned

## Selection

- Benchmark-only papers count as adjacent.

## Writing

- Open each theme with its result.

## Podcast

- Keep the pace brisk.
`;
const NOTES = [
  { scope: 'selection', text: 'Benchmark-only papers count as adjacent.' },
  { scope: 'writing', text: 'Open each theme with its result.' },
  { scope: 'podcast', text: 'Keep the pace brisk.' },
];

describe('parseLearnedMarkdown', () => {
  it('reads each note under the heading of its scope', () => {
    expect(parseLearnedMarkdown(LEARNED)).toEqual(NOTES);
  });

  it('reads an older, unsectioned learned.md as selection notes', () => {
    const out = parseLearnedMarkdown('- prefers released code\n* skips benchmarks\n');
    expect(out.map((n) => [n.scope, n.text])).toEqual([
      ['selection', 'prefers released code'],
      ['selection', 'skips benchmarks'],
    ]);
  });

  it('trims a note to one short line, and reads a missing file as no notes', () => {
    const [note] = parseLearnedMarkdown(`-   Keep   this.  ${'x'.repeat(MAX_NOTE_CHARS)}`);
    expect(note.text).toHaveLength(MAX_NOTE_CHARS);
    expect(note.text).toMatch(/^Keep this\. x+$/);
    expect(parseLearnedMarkdown(undefined)).toEqual([]);
  });
});

describe('notesForScope', () => {
  it("gives only that scope's notes", () => {
    expect(notesForScope(NOTES, 'writing')).toEqual([NOTES[1]]);
    expect(notesForScope([NOTES[1]], 'selection')).toEqual([]);
  });
});

describe('addRules', () => {
  it('adds each note under its heading and keeps the rest of the text', () => {
    const { text, added, leftOut } = addRules(LEARNED, [
      { scope: 'selection', text: 'Skip surveys.' },
      { scope: 'podcast', text: 'Name the method in plain words.' },
    ]);
    expect({ added, leftOut }).toEqual({ added: 2, leftOut: 0 });
    expect(text).toBe(
      LEARNED.replace('count as adjacent.\n', 'count as adjacent.\n- Skip surveys.\n').replace(
        'pace brisk.\n',
        'pace brisk.\n- Name the method in plain words.\n'
      )
    );
  });

  it('makes a heading that is missing', () => {
    const { text } = addRules('', [{ scope: 'writing', text: 'Lead with the result.' }]);
    expect(text).toBe('## Writing\n\n- Lead with the result.\n');
  });

  it('drops malformed notes, unknown scopes and notes that are there already', () => {
    const out = addRules(LEARNED, [
      { scope: 'selection', text: '  Benchmark-only   papers count as adjacent.  ' },
      { scope: 'mood', text: 'Unknown scope.' },
      { scope: 'writing', text: '   ' },
      null,
    ]);
    expect(out).toEqual({ text: LEARNED, added: 0, leftOut: 0 });
    expect(addRules(LEARNED, 'nope').added).toBe(0);
  });

  it('leaves out a note that a full heading has no room for', () => {
    const full = `## Selection\n\n${Array.from(
      { length: MAX_NOTES_PER_SCOPE },
      (_, i) => `- Note ${i}`
    ).join('\n')}\n`;
    const out = addRules(full, [{ scope: 'selection', text: 'One too many.' }]);
    expect(out).toEqual({ text: full, added: 0, leftOut: 1 });
  });
});
