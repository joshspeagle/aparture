import { describe, it, expect } from 'vitest';
import {
  speakableId,
  toReadableText,
  toPlainSpokenText,
  toSpokenText,
  toTaggedSpokenText,
  wordsOf,
} from '../../../lib/podcast/speakableId.js';
import {
  countSpokenWords,
  findUnspeakable,
  MAX_CHAPTER_WORDS,
  scriptAsBriefing,
  validateScript,
} from '../../../lib/podcast/script.js';

const IDS = ['2611.40777', '2612.27730'];

const makeScript = (overrides = {}) => ({
  title: 'Two papers on calibration',
  chapters: [
    {
      title: 'Neutron stars',
      paperIds: ['2611.40777'],
      turns: [
        { speaker: 'A', text: 'The fit needs 80,000 simulations, in [[2611.40777]].' },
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

describe('speakableId', () => {
  it.each([
    ['2612.27730', 'twenty-six twelve, dot, two seven seven three zero'],
    ['2611.40777v3', 'twenty-six eleven, dot, four zero seven seven seven'],
    ['0704.0001', 'oh seven oh four, dot, zero zero zero one'],
    ['2010.12345', 'twenty ten, dot, one two three four five'],
    ['astro-ph/0601001', 'astro ph, slash, zero six zero one zero zero one'],
    ['math.GT/0309136', 'math, slash, zero three zero nine one three six'],
  ])('%s', (id, spoken) => {
    expect(speakableId(id)).toBe(spoken);
  });

  it('turns a marked paper into words for the voice and an ID for the reader', () => {
    const text = 'That is [[2612.27730]].';
    expect(toSpokenText(text)).toBe(
      'That is archive twenty-six twelve, dot, two seven seven three zero.'
    );
    expect(toReadableText(text)).toBe('That is arXiv:2612.27730.');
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
  expect(toTaggedSpokenText('They fixed it |okay|, <laugh> and [[2612.27730]] ran.')).toBe(
    'They fixed it, [laughs] and archive twenty-six twelve, dot, two seven seven three zero ran.'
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
  it.each([
    ['$\\sigma_8$', 'a symbol'],
    ['σ₈ is lower', 'a symbol'],
    ['0.81 ± 0.02', 'a symbol'],
    ['0.81 +/- 0.02', 'a symbol'],
    ['30° away', 'a symbol'],
    ['one M☉', 'a symbol'],
    ['5 µm', 'a symbol'],
    ['the mean ⟨v⟩', 'a symbol'],
    ['𝜎 is lower', 'a symbol'],
    ['**bold**', 'a symbol'],
    ['[laughs] right', 'a symbol'],
    ['right 🙂', 'a symbol'],
    ['about 3e-21', 'a power of ten in notation'],
    ['1e12 solar masses', 'a power of ten in notation'],
    ['10–21 grams', 'a power of ten in notation'],
    ['10-21 grams', 'a power of ten in notation'],
    ['300 km s-1', 'a unit with an exponent'],
    ['5 mJy beam-1', 'a unit with an exponent'],
    ['a box of 3 cm3', 'a unit with an exponent'],
    ['at 5000 Å', 'a symbol'],
    ['the mass Mₓ', 'a symbol'],
    ['the [O III] line', 'a symbol'],
    ['a density of 10 cm-3', 'a unit with an exponent'],
    ['see https://arxiv.org', 'a web address'],
    ['the code is at github.com/foo/bar', 'a web address'],
    ['paper 2612.27730 says', 'an arXiv ID outside [[ ]]'],
    ['paper 2612.27730v2 says', 'an arXiv ID outside [[ ]]'],
    ['paper astro-ph/0601001 says', 'an arXiv ID outside [[ ]]'],
    ['<cough> right', 'a sound the voices do not have'],
    ['<LAUGH> right', 'a sound the voices do not have'],
    ['a < b', 'a symbol'],
    [
      'it fell |36 percent?| more',
      'a reaction between bars that is over 30 characters, or has a number or symbol in it',
    ],
    ['the odds |ratio', 'a symbol'],
    ['(laughs) right', 'a stage direction'],
    ['Speaker B: hello', 'a speaker label'],
    ['A: hello', 'a speaker label'],
  ])('refuses %s', (text, what) => {
    expect(findUnspeakable(text)?.what).toBe(what);
  });

  it.each([
    'It drops by 36 percent, from 2.6 million to 80,000.',
    'Müller, Özel, and D’Angelo use H beta at a redshift of 3.4.',
    'The signal-to-noise ratio of GW150914 is 24.',
    'That is [[2612.27730]] and [[astro-ph/0601001]].',
    'PSR J1748-2446ad and 1E 0657-558 were seen in 2020-2024.',
    'The CO(2-1) line of Kepler-16 b, and WASP-12b; and/or both.',
    'PSR J0030+0451, WD 1145+017, and ʻOumuamua at 1420.4058 megahertz.',
    'The muon g-2 anomaly, the K-2 and J-1 levels, and CO(10-9).',
    'A gain of 10-20 percent (beating the baseline by three points) in 10-15 minutes.',
    'A type-2 error, an F-1 car… and “that” is it!',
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
    expect(check(withTurn('See [[2501.00001]].', ['2501.00001'])).errors.join()).toContain(
      'unknown paper: 2501.00001'
    );
  });

  it('refuses a listed paper that is never said, and a said paper that is not listed', () => {
    expect(check(withTurn('Nothing cited.')).errors[0]).toContain('never says [[2611.40777]]');
    expect(check(withTurn('See [[2612.27730]].', [])).errors[0]).toContain('does not list it');
  });

  it('refuses text a voice cannot read, and quotes it', () => {
    const { errors } = check(withTurn('In [[2611.40777]] the mass is 1.4 M_sun.'));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('"_"');
  });

  it('refuses a turn that is only a sound', () => {
    for (const text of ['<sigh>', '<chuckle>…']) {
      expect(check(withTurn(text, [])).errors[0]).toContain('has no words');
    }
  });

  it('refuses a chapter with nothing but reactions, which most voices cannot say', () => {
    const script = withTurn('|Right, okay|', []);
    script.chapters[0].turns = script.chapters[0].turns.map((t) => ({ ...t, text: '|Right|' }));
    expect(check(script).errors.join()).toContain('has only reactions');
  });

  it('refuses a chapter too long for one speech request', () => {
    const { errors } = check(withTurn(`[[2611.40777]] ${'word '.repeat(MAX_CHAPTER_WORDS)}`));
    expect(errors[0]).toContain(`the limit is ${MAX_CHAPTER_WORDS}`);
  });

  it('turns typographic hyphens into plain ones', () => {
    const { script, errors } = check(withTurn('[[2611.40777]] is a two\u2011host show.'));
    expect(errors).toEqual([]);
    expect(script.chapters[0].turns[0].text).toBe('[[2611.40777]] is a two-host show.');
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
      check(withTurn(`[[2611.40777]] ${'word '.repeat(MAX_CHAPTER_WORDS - 50)}`), 'short')
        .lengthNote
    ).toBeNull();
  });

  it('counts an ID as the words it is spoken with', () => {
    expect(countSpokenWords([{ text: '[[2612.27730]]' }])).toBe(9);
    expect(countSpokenWords([{ text: 'It fell <short pause> |wow| twice.' }])).toBe(4);
  });
});

it('scriptAsBriefing hands the claims check each chapter with readable IDs', () => {
  expect(scriptAsBriefing(makeScript())).toEqual({
    executiveSummary: expect.stringContaining('Host B has not'),
    themes: [
      {
        title: 'Neutron stars',
        paperIds: ['2611.40777'],
        argument:
          'A: The fit needs 80,000 simulations, in arXiv:2611.40777.\nB: What did nested sampling need?',
      },
    ],
  });
});
