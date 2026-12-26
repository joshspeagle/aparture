import { describe, it, expect } from 'vitest';
import { linesFor, toReaction } from '../../../lib/memory/reactions.js';

const at = (iso) => Date.parse(iso);
const T1 = '2026-06-02T13:00:00.000Z';
const T2 = '2026-06-03T13:00:00.000Z';

describe('toReaction', () => {
  const event = (fields) => ({ timestamp: at(T1), briefingDate: '2026-06-02', ...fields });
  const reaction = (fields) => ({ at: T1, run: 'R', source: 'app', ...fields });

  it.each([
    [
      { type: 'star', arxivId: '2606.00001v2', score: 8 },
      { type: 'star', id: '2606.00001' },
    ],
    [
      { type: 'dismiss', arxivId: 'hep-th/9901001' },
      { type: 'dismiss', id: 'hep-th/9901001' },
    ],
    [
      {
        type: 'filter-override',
        arxivId: '2606.00001',
        originalVerdict: 'YES',
        newVerdict: 'NO',
      },
      { type: 'verdict-change', id: '2606.00001', from: 'YES', to: 'NO' },
    ],
    [
      { type: 'paper-comment', arxivId: '2606.00001', text: 'Too narrow' },
      { type: 'comment', id: '2606.00001', text: 'Too narrow' },
    ],
    [
      { type: 'general-comment', text: 'Shorter' },
      { type: 'comment', text: 'Shorter' },
    ],
    [
      { type: 'scoped-feedback', scope: { kind: 'bucket', bucket: 'maybe' }, text: 'Too many' },
      { type: 'comment', text: 'Too many', about: 'the papers that the filter marked MAYBE' },
    ],
    [
      { type: 'answer', questionId: 'q1', question: 'More surveys?', answer: 'Yes' },
      { type: 'answer', question: 'More surveys?', answer: 'Yes' },
    ],
  ])('turns %o into a reaction', (fields, expected) => {
    expect(toReaction(event(fields), 'R')).toEqual(reaction(expected));
  });

  it('dates an edited comment by its edit', () => {
    const edited = event({ type: 'general-comment', text: 'New words', editedAt: at(T2) });
    expect(toReaction(edited, null)).toMatchObject({ at: T2, run: null });
  });

  it.each([
    ['test feedback', { type: 'star', arxivId: '2606.00001', testMode: true }],
    ['a verdict that the filter cannot give', { type: 'filter-override', originalVerdict: 123 }],
    ['a comment without text', { type: 'paper-comment', arxivId: '2606.00001', text: '' }],
    ['an unknown type', { type: 'something' }],
    ['an event without a time', { type: 'general-comment', text: 'x', timestamp: undefined }],
    ['an impossible time', { type: 'general-comment', text: 'x', timestamp: 1e300 }],
    ['a star without a paper', { type: 'star' }],
  ])('leaves out %s', (_, fields) => {
    expect(toReaction(event(fields), 'R')).toBeNull();
  });
});

describe('linesFor', () => {
  const mark = (type, time, more = {}) => ({ type, id: '2606.00001', at: time, ...more });
  const typesFor = (reaction, saved) => linesFor(reaction, saved).map((r) => r.type);

  it('adds a star once', () => {
    expect(typesFor(mark('star', T1), [])).toEqual(['star']);
    expect(typesFor(mark('star', T1), [mark('star', T1)])).toEqual([]);
    expect(typesFor(mark('star', T1), [mark('star', T2, { atIsLate: true })])).toEqual([]);
  });

  it('takes back the opposite mark first, at the same time', () => {
    const lines = linesFor(mark('star', T2), [mark('dismiss', T1)]);
    expect(lines).toEqual([mark('undismiss', T2), mark('star', T2)]);
    expect(typesFor(mark('dismiss', T2), [mark('star', T1)])).toEqual(['unstar', 'dismiss']);
  });

  it('leaves a newer reaction in the folder alone, also one that took a star back', () => {
    expect(typesFor(mark('star', T1), [mark('dismiss', T2)])).toEqual([]);
    expect(typesFor(mark('star', T1), [mark('unstar', T2)])).toEqual([]);
    expect(typesFor(mark('star', T2), [mark('unstar', T1)])).toEqual(['star']);
  });

  it('goes by the times when the file has another order', () => {
    const saved = [mark('unstar', T2), mark('star', T1)];
    expect(typesFor(mark('star', T1), saved)).toEqual([]);
  });

  it('does not repeat a change of verdict that was loaded with a later time', () => {
    const change = { type: 'verdict-change', id: '2606.00001', from: 'YES', to: 'NO', at: T1 };
    expect(linesFor(change, [{ ...change, at: T2, atIsLate: true }])).toEqual([]);
    expect(linesFor(change, [{ ...change, to: 'MAYBE' }])).toEqual([change]);
  });

  it('adds a change of verdict again when the reader returns to it', () => {
    const change = { type: 'verdict-change', id: '2606.00001', from: 'YES', to: 'NO', at: T2 };
    const saved = [
      { ...change, at: T1 },
      { ...change, at: T1, to: 'MAYBE' },
    ];
    expect(linesFor(change, saved)).toEqual([change]);
  });

  it('keeps equal comments that were made at different times', () => {
    const comment = { type: 'comment', text: 'Good day', at: T1 };
    expect(linesFor(comment, [comment])).toEqual([]);
    expect(linesFor({ ...comment, at: T2 }, [comment])).toHaveLength(1);
  });
});
