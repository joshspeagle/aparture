// The one change that a briefing proposes. The memory folder is real, and `ask`
// stands in for the model.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abortError } from '../../../lib/abort.js';
import { unusableReply } from '../../../lib/daily/askModel.js';
import { edited } from '../../../lib/memory/edits.js';
import { suggestChange } from '../../../lib/daily/suggest.js';

let dir;
let ask;
let log;
const write = (name, content) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), content);
};
const addRun = (run, briefing = {}) => {
  write(`runs/${run}/run.json`, JSON.stringify({ run }));
  write(`runs/${run}/briefing.json`, JSON.stringify(briefing));
};
const react = (...reactions) =>
  write('feedback.jsonl', reactions.map((reaction) => `${JSON.stringify(reaction)}\n`).join(''));

const star = (n, day, run = day) => ({
  at: `${day}T10:00:00Z`,
  run,
  source: 'page',
  type: 'star',
  id: `2612.0000${n}`,
});
const comment = { ...star(1, '2026-12-21'), type: 'comment', id: undefined, text: 'No surveys' };
const ENOUGH = [star(1, '2026-12-18'), star(2, '2026-12-21'), star(3, '2026-12-21')];
const NOTHING = { edit: null, question: null };
const EMPTY_EDIT = { file: '', section: '', find: '', replace: '', why: '', papers: [] };
const RULE = {
  file: 'learned.md',
  section: 'Selection',
  find: '',
  replace: '- No surveys',
  why: 'You skipped three surveys.',
  papers: ['2612.00001'],
};
const QUESTION = { text: 'More theory?', options: ['Yes', 'No'] };

const suggest = () =>
  suggestChange({
    memoryDir: dir,
    day: '2026-12-22',
    remembered: [{ id: '2612.00001', title: 'Wide streams' }],
    models: async () => ({ names: { writing: 'm' }, ask }),
    log,
  });
const replyWith = (edit, question = { text: '', options: [] }) =>
  ask.mockResolvedValue({ edit: { ...EMPTY_EDIT, ...edit }, question });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'suggest-'));
  ask = vi.fn();
  log = vi.fn();
  write('config.json', '{"format": 1}');
  write('profile.md', 'I study stars. I like maps. I like code.\n');
  write('learned.md', '## Selection\n\n- Prefer code\n\n## Writing\n\n## Podcast\n');
  addRun('2026-12-18');
  addRun('2026-12-21');
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('when the model is asked', () => {
  it.each([
    ['there is no reaction', []],
    ['two papers were marked', ENOUGH.slice(1)],
    ['all marks are from one briefing', [1, 2, 3].map((n) => star(n, '2026-12-21'))],
    ['a mark was taken back', [...ENOUGH, { ...star(3, '2026-12-22'), type: 'unstar' }]],
    [
      'nothing is new since the last briefing',
      ENOUGH.map((r) => ({ ...r, at: '2026-12-20T10:00:00Z' })),
    ],
    ['the reactions are older than 90 days', [{ ...comment, at: '2026-09-01T10:00:00Z' }]],
  ])('no call is made when %s', async (_, reactions) => {
    react(...reactions);
    expect(await suggest()).toEqual(NOTHING);
    expect(ask).not.toHaveBeenCalled();
  });

  it('a skip with its reason is enough, and the model sees the reason', async () => {
    react({ ...star(1, '2026-12-21'), type: 'dismiss', text: 'Too\nincremental' });
    await suggest();
    expect(ask.mock.calls[0][0].prompt).toContain('2026-12-21 skipped it: "Too incremental"');
  });

  it('one comment is enough, and the model sees what was said and proposed', async () => {
    addRun('2026-12-20', { edit: { ...RULE, replace: '- No maps' }, question: QUESTION });
    const decline = { type: 'proposal-decision', proposal: 'p1', decision: 'decline' };
    react({ ...star(1, '2026-12-20'), ...decline, id: undefined }, star(1, '2026-12-20'), comment);
    replyWith({});
    expect(await suggest()).toEqual(NOTHING);
    const [{ prompt, model }] = ask.mock.calls[0];
    expect(model).toBe('m');
    expect(prompt).toContain('- 2612.00001 Wide streams: 2026-12-20 starred it');
    expect(prompt).toContain('- On a whole briefing, 2026-12-21: "No surveys"');
    expect(prompt).toContain('- 2026-12-20, decline: - No maps');
    expect(prompt).toContain('- 2026-12-20, a question: More theory?');
    expect(prompt).toContain('I study stars.');
    expect(prompt).not.toContain('{{');
  });

  it('one answer to an earlier question is enough to call the model', async () => {
    react({
      at: '2026-12-21T10:00:00Z',
      run: '2026-12-21',
      source: 'page',
      type: 'answer',
      question: 'More theory?',
      answer: 'Yes',
    });
    replyWith({});
    await suggest();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0][0].prompt).toContain('Asked "More theory?", they answered "Yes"');
  });
});

describe('what becomes of the reply', () => {
  beforeEach(() => react(...ENOUGH));

  it('does not repeat a change that the reader declined in the skill’s chat', async () => {
    const at = '2026-12-21T12:00:00Z';
    const said = { type: 'proposal-decision', proposal: 'chat', decision: 'decline' };
    react(...ENOUGH, { at, run: null, source: 'chat', ...said, text: RULE.replace });
    replyWith(RULE, QUESTION);
    expect(await suggest()).toEqual({ edit: null, question: QUESTION });
    expect(ask.mock.calls[0][0].prompt).toContain('- 2026-12-21, decline: - No surveys');
  });

  it('gives a rule its form, and leaves out a question beside it', async () => {
    replyWith({ ...RULE, section: ' selection', replace: 'No surveys,\nplease' }, QUESTION);
    expect(await suggest()).toEqual({
      edit: { ...RULE, replace: '- No surveys, please' },
      question: null,
    });
  });

  it.each([
    ['whose text to replace is gone', { ...RULE, find: '- No maps' }],
    ['whose text to replace stands twice', { ...RULE, file: 'profile.md', find: 'I like' }],
    ['that is there already', { ...RULE, replace: 'Prefer code' }],
    ['of another file', { ...RULE, file: 'config.json' }],
    ['under no heading', { ...RULE, section: 'Taste' }],
    ['without a reason', { ...RULE, why: ' ' }],
  ])('drops an edit %s, and asks its question', async (_, edit) => {
    replyWith(edit, QUESTION);
    expect(await suggest()).toEqual({ edit: null, question: QUESTION });
  });

  it('adds no rule to a full heading, and can still replace one', async () => {
    const rules = Array.from({ length: 12 }, (_, i) => `- Rule ${i}.\n`).join('');
    write('learned.md', `## Selection\n\n${rules}\n## Writing\n`);
    replyWith(RULE);
    expect(await suggest()).toEqual(NOTHING);
    replyWith({ ...RULE, find: '- Rule 3.' });
    expect((await suggest()).edit).toMatchObject({ find: 'Rule 3.', replace: 'No surveys' });
  });

  it.each([
    ['- Rule one\n', '- No surveys\n'],
    ['- Rule one', 'No surveys'],
    ['Rule one', '- No surveys'],
  ])('changes the rule %j to %j and leaves the next one alone', async (find, replace) => {
    write('learned.md', '## Selection\n\n- Rule one\n- Rule two\n');
    replyWith({ ...RULE, find, replace });
    const { edit } = await suggest();
    const after = edited(fs.readFileSync(path.join(dir, 'learned.md'), 'utf8'), edit);
    expect(after).toBe('## Selection\n\n- No surveys\n- Rule two\n');
  });

  it.each(['- No surveys', 'No surveys'])(
    'never repeats an edit that the reader declined, given as "%s"',
    async (replace) => {
      replyWith({ ...RULE, replace });
      const { edit } = await suggest();
      expect(edit.replace).toBe('- No surveys');

      addRun('2026-12-21', { edit });
      const decision = { type: 'proposal-decision', proposal: 'p1', decision: 'decline' };
      react(...ENOUGH, { ...star(1, '2026-12-21'), id: undefined, ...decision });
      expect((await suggest()).edit).toBeNull();
    }
  );

  it.each([[null], ['no JSON'], [{}], [{ edit: 'x', question: { text: 'Why?', options: 'Yes' } }]])(
    'takes %j for no suggestion',
    async (reply) => {
      ask.mockResolvedValue(reply);
      expect(await suggest()).toEqual(NOTHING);
    }
  );

  it('lets the run go on after any failure, and ends it when the reader stopped it', async () => {
    ask.mockRejectedValue(unusableReply('The reply was no JSON.'));
    expect(await suggest()).toEqual(NOTHING);
    expect(log.mock.lastCall[0]).toContain('The reply was no JSON.');
    ask.mockRejectedValue(Object.assign(new Error('bad key'), { status: 401 }));
    expect(await suggest()).toEqual(NOTHING);
    ask.mockRejectedValue(abortError());
    await expect(suggest()).rejects.toThrow(abortError().message);
  });
});
