import { describe, it, expect } from 'vitest';
import {
  toReadableText,
  toPlainSpokenText,
  toSpokenText,
  toTaggedSpokenText,
  wordsOf,
} from '../../../lib/podcast/marks.js';
import {
  countSpokenWords,
  findUnspeakable,
  scriptAsBriefing,
  validateScript,
} from '../../../lib/podcast/script.js';
import { MAX_CHAPTER_WORDS } from '../../../lib/notebooklm/podcastLength.js';
import SPOKEN from '../../fixtures/podcast/spoken.json' with { type: 'json' };

const IDS = ['2611.40777', '2612.27730'];

const makeScript = (overrides = {}) => ({
  title: 'Two papers on calibration',
  chapters: [
    {
      title: 'Neutron stars',
      paperIds: ['2611.40777'],
      turns: [
        { speaker: 'A', text: 'The new fit [[2611.40777]] needs 80,000 simulations.' },
        { speaker: 'B', text: 'What did nested sampling need?' },
      ],
    },
  ],
  ...overrides,
});

const withTurn = (text, paperIds = ['2611.40777']) =>
  makeScript({
    chapters: [
      {
        title: 'One',
        paperIds,
        turns: [{ speaker: 'A', text }],
      },
    ],
  });

describe('paper marks', () => {
  it('are silent for the voice and an ID for the reader', () => {
    const text = 'Talts and colleagues [[2612.27730]] do that. [[astro-ph/0601001]]';
    expect(toSpokenText(text)).toBe('Talts and colleagues do that.');
    expect(toSpokenText('Two of them ([[2612.27730]], [[2611.40777]]) do.')).toBe(
      'Two of them do.'
    );
    expect(toSpokenText('Talts, [[2612.27730]], checks it.')).toBe('Talts, checks it.');
    expect(toReadableText(text)).toBe(
      'Talts and colleagues arXiv:2612.27730 do that. arXiv:astro-ph/0601001'
    );
  });

  it('leaves sounds to the voice and shows the reader what is said', () => {
    const text = "<laugh> So they fixed it |mm, okay| and got 6.7. <short pause> That's it.";
    expect(toSpokenText(text)).toBe(text);
    expect(toPlainSpokenText('They fixed it |okay|, <laugh> and ran it again.')).toBe(
      'They fixed it, and ran it again.'
    );
    expect(toPlainSpokenText('fixed it|okay|and ran')).toBe('fixed it and ran');
    expect(toPlainSpokenText('fixed it |<laugh> okay| and ran')).toBe('fixed it and ran');
    expect(toPlainSpokenText('|Right|. The truth, |okay|, so it works.')).toBe(
      'The truth, so it works.'
    );
    expect(toReadableText(text)).toBe("So they fixed it (mm, okay) and got 6.7. That's it.");
    expect(wordsOf('It is low,<sigh>and lower |no way?|.')).toBe('It is low, and lower (no way?).');
  });
});

it('gives ElevenLabs its own tags for the sounds, and drops the reactions', () => {
  expect(toTaggedSpokenText('They fixed it |okay|, <laugh> and Talts [[2612.27730]] ran.')).toBe(
    'They fixed it, [laughs] and Talts ran.'
  );
  expect(toTaggedSpokenText('Low,<sigh>and <short pause>lower |<laugh> no|.')).toBe(
    'Low, [sighs] and [short pause] lower.'
  );
  expect(toTaggedSpokenText('<chuckle> |Right|. So <long pause> yes.')).toBe(
    '[chuckles]. So [long pause] yes.'
  );
});

it('keeps the space before a decimal without a leading zero', () => {
  expect(toReadableText('A scatter of .5 dex , they said .')).toBe(
    'A scatter of .5 dex, they said.'
  );
  expect(toPlainSpokenText('|Right|. .5 dex is a lot.')).toBe('.5 dex is a lot.');
});

describe('findUnspeakable', () => {
  // tests/skill/test_podcast.py holds the skill's checker to the same lines.
  it.each(SPOKEN.refused)('refuses %s', (text, what) => {
    expect(findUnspeakable(text)?.what).toBe(what);
  });

  it.each([
    ...SPOKEN.accepted,
    '<sigh> It took a month |a month?| to run. <long pause> Then it failed.',
  ])('accepts %s', (text) => {
    expect(findUnspeakable(text)).toBeNull();
  });
});

describe('validateScript', () => {
  const check = (raw, length) => validateScript(raw, { paperIds: IDS, length });

  it('accepts a script whose papers are known, listed, and said', () => {
    const result = check(makeScript());
    expect(result.errors).toEqual([]);
    expect(result.script.chapters).toHaveLength(1);
  });

  it('refuses a paper outside the briefing', () => {
    expect(check(withTurn('See it [[2501.00001]].', ['2501.00001'])).errors.join()).toContain(
      'unknown paper: 2501.00001'
    );
  });

  it('refuses a listed paper that is never said, and a said paper that is not listed', () => {
    expect(check(withTurn('Nothing cited.')).errors[0]).toContain('never says [[2611.40777]]');
    expect(check(withTurn('See it [[2612.27730]].', [])).errors[0]).toContain('does not list it');
  });

  it('refuses text a voice cannot read, and quotes it', () => {
    const { errors } = check(withTurn('In this fit [[2611.40777]] the mass is 1.4 M_sun.'));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('"_"');
  });

  it('refuses a turn that leaves the voice nothing to say', () => {
    for (const text of ['<sigh>', '<chuckle>…']) {
      expect(check(withTurn(text, [])).errors[0]).toContain('has no words');
    }
    expect(check(withTurn('[[2611.40777]].')).errors[0]).toContain('has no words');
  });

  it('warns about a mark that stands where a word should, without blocking it', () => {
    const problem = 'needs a [[mark]] to make sense';
    for (const text of [
      'This one is [[2611.40777]].',
      'Two papers, Talts and [[2611.40777]], agree.',
      '[[2611.40777]] shows it.',
    ]) {
      const { errors, warnings } = check(withTurn(text));
      expect(errors).toEqual([]);
      expect(warnings[0]).toContain(problem);
    }
    for (const text of [
      'Talts and colleagues [[2611.40777]] show it.',
      'It is called Memory by Design ([[2611.40777]]).',
      'They call it calibration. [[2611.40777]] And that helps.',
      'Talts et al. [[2611.40777]] check that.',
      'It is the one we started with [[2611.40777]], and it holds.',
    ]) {
      expect(check(withTurn(text)).warnings).toEqual([]);
    }
  });

  it('refuses a chapter with nothing but reactions, which most voices cannot say', () => {
    const script = withTurn('|Right, okay|', []);
    script.chapters[0].turns = script.chapters[0].turns.map((t) => ({ ...t, text: '|Right|' }));
    expect(check(script).errors.join()).toContain('has only reactions');
  });

  it('refuses a chapter too long for one speech request', () => {
    const { errors } = check(
      withTurn(`The fit [[2611.40777]] ${'word '.repeat(MAX_CHAPTER_WORDS)}`)
    );
    expect(errors[0]).toContain(`the limit is ${MAX_CHAPTER_WORDS}`);
  });

  it('turns typographic hyphens into plain ones', () => {
    const { script, errors } = check(withTurn('This fit [[2611.40777]] is a two\u2011host show.'));
    expect(errors).toEqual([]);
    expect(script.chapters[0].turns[0].text).toBe('This fit [[2611.40777]] is a two-host show.');
  });

  it('reports a malformed script instead of throwing', () => {
    for (const raw of [null, {}, { title: 'x', chapters: [] }, 'text']) {
      const result = check(raw);
      expect(result.script).toBeNull();
      expect(result.errors.length).toBeGreaterThan(0);
    }
  });

  it('notes a script far from the length asked for without blocking it', () => {
    const result = check(makeScript(), 'short');
    expect(result.errors).toEqual([]);
    expect(result.lengthNote).toContain('outside the 750 to 1200 asked for');
    expect(
      check(withTurn(`The fit [[2611.40777]] ${'word '.repeat(MAX_CHAPTER_WORDS - 50)}`), 'short')
        .lengthNote
    ).toBeNull();
  });

  it('counts only what is spoken', () => {
    expect(countSpokenWords([{ text: 'It is new [[2612.27730]].' }])).toBe(3);
    expect(countSpokenWords([{ text: 'It fell <short pause> |wow| twice.' }])).toBe(4);
  });
});

it('scriptAsBriefing hands the claims check each chapter with readable IDs', () => {
  expect(scriptAsBriefing(makeScript())).toEqual({
    executiveSummary: expect.stringContaining('rounded for speech'),
    themes: [
      {
        title: 'Neutron stars',
        paperIds: ['2611.40777'],
        argument:
          'A: The new fit arXiv:2611.40777 needs 80,000 simulations.\nB: What did nested sampling need?',
      },
    ],
  });
});
