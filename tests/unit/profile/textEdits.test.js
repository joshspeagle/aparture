import { describe, it, expect } from 'vitest';
import { applyEdits, locateEdit } from '../../../lib/profile/textEdits.js';

describe('locateEdit', () => {
  it('refuses an anchor that is missing or occurs more than once', () => {
    const profile = 'Methods:\n- Bayesian inference\n\nNot interested in:\n- Bayesian inference\n';
    const remove = (anchor) => ({ type: 'delete', anchor });
    expect(locateEdit(profile, remove('- vision'))).toEqual({ problem: 'missing' });
    expect(locateEdit(profile, remove('- Bayesian inference'))).toEqual({ problem: 'repeated' });
    expect(locateEdit('aaa', remove('aa'))).toEqual({ problem: 'repeated' });
    expect(applyEdits(profile, [remove('in:\n- Bayesian inference\n')])).toBe(
      'Methods:\n- Bayesian inference\n\nNot interested '
    );
  });
});

describe('applyEdits', () => {
  it('gives the same text in any order, also when one edit adds the anchor of another', () => {
    const text = 'I work on SBI. I follow MCMC methods.';
    const edits = [
      { type: 'insert', anchor: 'I work on SBI.', content: ' I also build on MCMC methods.' },
      { type: 'replace', anchor: 'MCMC methods', content: 'gradient-based samplers' },
    ];
    const expected =
      'I work on SBI. I also build on MCMC methods. I follow gradient-based samplers.';
    expect(applyEdits(text, edits)).toBe(expected);
    expect(applyEdits(text, [...edits].reverse())).toBe(expected);
  });

  it('keeps an insertion in front of a replacement that starts at the same place', () => {
    const edits = [
      { type: 'replace', anchor: 'two', content: 'TWO' },
      { type: 'insert', anchor: 'one ', content: 'and ' },
    ];
    expect(applyEdits('one two', edits)).toBe('one and TWO');
  });
});
