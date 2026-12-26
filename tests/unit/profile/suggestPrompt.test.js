import { describe, it, expect } from 'vitest';
import {
  citedEventIds,
  renderSuggestPrompt,
  pairCommentsWithOverrides,
} from '../../../lib/profile/suggestPrompt.js';

describe('renderSuggestPrompt', () => {
  const template = `CURRENT PROFILE:
{{profile}}

FEEDBACK:
{{feedback}}

END`;

  it('substitutes profile placeholder', () => {
    const out = renderSuggestPrompt(template, {
      profile: 'I study flows.',
      events: [],
    });
    expect(out).toContain('CURRENT PROFILE:\nI study flows.');
  });

  it('formats stars in the FEEDBACK section', () => {
    const out = renderSuggestPrompt(template, {
      profile: 'p',
      events: [
        {
          type: 'star',
          arxivId: '2504.01234',
          paperTitle: 'Circuit analysis',
          quickSummary: 'mech interp paper',
          score: 9.2,
          briefingDate: '2026-04-10',
        },
      ],
    });
    expect(out).toContain('STARS (1):');
    expect(out).toContain('2504.01234');
    expect(out).toContain('Circuit analysis');
  });

  it('formats dismisses, paper-comments, and general-comments into distinct sections', () => {
    const out = renderSuggestPrompt(template, {
      profile: 'p',
      events: [
        {
          type: 'dismiss',
          arxivId: '2504.02345',
          paperTitle: 'Bench paper',
          quickSummary: 's',
          score: 6,
          briefingDate: '2026-04-10',
        },
        {
          type: 'paper-comment',
          arxivId: '2504.03456',
          paperTitle: 'Head paper',
          quickSummary: 's',
          score: 8,
          text: 'good angle',
          briefingDate: '2026-04-11',
        },
        { type: 'general-comment', text: 'too much theory', briefingDate: '2026-04-14' },
      ],
    });
    expect(out).toContain('DISMISSES (1):');
    expect(out).toContain('PER-PAPER COMMENTS (1):');
    expect(out).toContain('GENERAL COMMENTS (1):');
    expect(out).toContain('good angle');
    expect(out).toContain('too much theory');
  });

  it('omits sections with zero events instead of showing empty lists', () => {
    const out = renderSuggestPrompt(template, { profile: 'p', events: [] });
    expect(out).not.toContain('STARS');
    expect(out).not.toContain('DISMISSES');
    expect(out).toContain('FEEDBACK:');
  });
});

describe('renderSuggestPrompt — new scoped-feedback sections', () => {
  const baseTemplate = 'PROFILE:\n{{profile}}\n\nFEEDBACK:\n{{feedback}}';
  const profile = 'P';

  it('emits BUCKET-LEVEL OBSERVATIONS section when bucket events present', () => {
    const events = [
      {
        id: '1',
        type: 'scoped-feedback',
        scope: { kind: 'bucket', bucket: 'YES' },
        text: 'too narrow',
        briefingDate: '2026-05-17',
        timestamp: 1,
      },
    ];
    const out = renderSuggestPrompt(baseTemplate, { profile, events, briefings: {} });
    expect(out).toMatch(/BUCKET-LEVEL OBSERVATIONS \(1\):/);
    expect(out).toMatch(/YES/);
    expect(out).toMatch(/too narrow/);
  });

  it('emits SCORE-REVIEW NOTES section when score-review events present', () => {
    const events = [
      {
        id: '1',
        type: 'scoped-feedback',
        scope: { kind: 'score-review' },
        text: 'compressed',
        briefingDate: '2026-05-17',
        timestamp: 1,
      },
    ];
    const out = renderSuggestPrompt(baseTemplate, { profile, events, briefings: {} });
    expect(out).toMatch(/SCORE-REVIEW NOTES \(1\):/);
    expect(out).toMatch(/compressed/);
  });

  it('emits RUN-LEVEL OBSERVATIONS section when run events present', () => {
    const events = [
      {
        id: '1',
        type: 'scoped-feedback',
        scope: { kind: 'run' },
        text: 'too aggressive',
        briefingDate: '2026-05-17',
        timestamp: 1,
      },
    ];
    const out = renderSuggestPrompt(baseTemplate, { profile, events, briefings: {} });
    expect(out).toMatch(/RUN-LEVEL OBSERVATIONS \(1\):/);
    expect(out).toMatch(/too aggressive/);
  });

  it('omits empty sections (no events of a kind → no section header)', () => {
    const events = [
      {
        id: '1',
        type: 'scoped-feedback',
        scope: { kind: 'bucket', bucket: 'YES' },
        text: 'x',
        briefingDate: '2026-05-17',
        timestamp: 1,
      },
    ];
    const out = renderSuggestPrompt(baseTemplate, { profile, events, briefings: {} });
    expect(out).not.toMatch(/SCORE-REVIEW NOTES/);
    expect(out).not.toMatch(/RUN-LEVEL OBSERVATIONS/);
  });

  it('section order: STARS, DISMISSES, PER-PAPER COMMENTS, GENERAL COMMENTS, FILTER OVERRIDES, BUCKET-LEVEL, SCORE-REVIEW, RUN-LEVEL', () => {
    const samplePaper = { arxivId: '2511.0001', paperTitle: 'P' };
    // paper-comment uses a different arxivId so it stays standalone (does not pair with the filter-override)
    const events = [
      { id: '1', type: 'star', ...samplePaper, briefingDate: '2026-05-17', timestamp: 1 },
      { id: '2', type: 'dismiss', ...samplePaper, briefingDate: '2026-05-17', timestamp: 2 },
      {
        id: '3',
        type: 'paper-comment',
        arxivId: '2511.0002',
        paperTitle: 'Q',
        text: 'c',
        briefingDate: '2026-05-17',
        timestamp: 3,
      },
      { id: '4', type: 'general-comment', text: 'g', briefingDate: '2026-05-17', timestamp: 4 },
      {
        id: '5',
        type: 'filter-override',
        ...samplePaper,
        originalVerdict: 'NO',
        newVerdict: 'YES',
        briefingDate: '2026-05-17',
        timestamp: 5,
      },
      {
        id: '6',
        type: 'scoped-feedback',
        scope: { kind: 'bucket', bucket: 'YES' },
        text: 'b',
        briefingDate: '2026-05-17',
        timestamp: 6,
      },
      {
        id: '7',
        type: 'scoped-feedback',
        scope: { kind: 'score-review' },
        text: 's',
        briefingDate: '2026-05-17',
        timestamp: 7,
      },
      {
        id: '8',
        type: 'scoped-feedback',
        scope: { kind: 'run' },
        text: 'r',
        briefingDate: '2026-05-17',
        timestamp: 8,
      },
    ];
    const out = renderSuggestPrompt(baseTemplate, { profile, events, briefings: {} });
    const order = [
      'STARS',
      'DISMISSES',
      'PER-PAPER COMMENTS',
      'GENERAL COMMENTS',
      'FILTER OVERRIDES',
      'BUCKET-LEVEL OBSERVATIONS',
      'SCORE-REVIEW NOTES',
      'RUN-LEVEL OBSERVATIONS',
    ];
    const positions = order.map((h) => out.indexOf(h));
    for (let i = 1; i < positions.length; i++) {
      expect(positions[i]).toBeGreaterThan(positions[i - 1]);
    }
  });
});

describe('pairCommentsWithOverrides', () => {
  it('pairs single comment with single override on same (arxivId, briefingDate)', () => {
    const events = [
      {
        id: '1',
        type: 'paper-comment',
        arxivId: '2511.0001',
        text: 'rationale',
        briefingDate: '2026-05-17',
        timestamp: 1,
      },
      {
        id: '2',
        type: 'filter-override',
        arxivId: '2511.0001',
        originalVerdict: 'NO',
        newVerdict: 'YES',
        briefingDate: '2026-05-17',
        timestamp: 2,
      },
    ];
    const { pairedOverrides, standaloneComments, standaloneOverrides } =
      pairCommentsWithOverrides(events);
    expect(pairedOverrides).toHaveLength(1);
    expect(pairedOverrides[0].override.id).toBe('2');
    expect(pairedOverrides[0].comments).toHaveLength(1);
    expect(pairedOverrides[0].comments[0].id).toBe('1');
    expect(standaloneComments).toHaveLength(0);
    expect(standaloneOverrides).toHaveLength(0);
  });

  it('includes ALL comments inline under the override (multi-comment, chronological)', () => {
    const events = [
      {
        id: '1',
        type: 'paper-comment',
        arxivId: '2511.0001',
        text: 'first',
        briefingDate: '2026-05-17',
        timestamp: 1,
      },
      {
        id: '2',
        type: 'paper-comment',
        arxivId: '2511.0001',
        text: 'second',
        briefingDate: '2026-05-17',
        timestamp: 2,
      },
      {
        id: '3',
        type: 'filter-override',
        arxivId: '2511.0001',
        originalVerdict: 'NO',
        newVerdict: 'YES',
        briefingDate: '2026-05-17',
        timestamp: 3,
      },
    ];
    const { pairedOverrides } = pairCommentsWithOverrides(events);
    expect(pairedOverrides[0].comments).toHaveLength(2);
    expect(pairedOverrides[0].comments[0].text).toBe('first');
    expect(pairedOverrides[0].comments[1].text).toBe('second');
  });

  it('uses most recent override when multi-override on same key; earlier override unpaired', () => {
    const events = [
      {
        id: '1',
        type: 'paper-comment',
        arxivId: '2511.0001',
        text: 'c',
        briefingDate: '2026-05-17',
        timestamp: 1,
      },
      {
        id: '2',
        type: 'filter-override',
        arxivId: '2511.0001',
        originalVerdict: 'NO',
        newVerdict: 'YES',
        briefingDate: '2026-05-17',
        timestamp: 2,
      },
      {
        id: '3',
        type: 'filter-override',
        arxivId: '2511.0001',
        originalVerdict: 'YES',
        newVerdict: 'MAYBE',
        briefingDate: '2026-05-17',
        timestamp: 3,
      },
    ];
    const { pairedOverrides, standaloneOverrides } = pairCommentsWithOverrides(events);
    expect(pairedOverrides).toHaveLength(1);
    expect(pairedOverrides[0].override.id).toBe('3');
    expect(standaloneOverrides).toHaveLength(1);
    expect(standaloneOverrides[0].id).toBe('2');
  });

  it('comments without override stay in standaloneComments', () => {
    const events = [
      {
        id: '1',
        type: 'paper-comment',
        arxivId: '2511.0001',
        text: 'c',
        briefingDate: '2026-05-17',
        timestamp: 1,
      },
    ];
    const { pairedOverrides, standaloneComments } = pairCommentsWithOverrides(events);
    expect(pairedOverrides).toHaveLength(0);
    expect(standaloneComments).toHaveLength(1);
  });

  it('overrides without comment stay in standaloneOverrides', () => {
    const events = [
      {
        id: '1',
        type: 'filter-override',
        arxivId: '2511.0001',
        originalVerdict: 'NO',
        newVerdict: 'YES',
        briefingDate: '2026-05-17',
        timestamp: 1,
      },
    ];
    const { pairedOverrides, standaloneOverrides } = pairCommentsWithOverrides(events);
    expect(pairedOverrides).toHaveLength(0);
    expect(standaloneOverrides).toHaveLength(1);
  });

  it('different briefingDates do not pair', () => {
    const events = [
      {
        id: '1',
        type: 'paper-comment',
        arxivId: '2511.0001',
        text: 'c',
        briefingDate: '2026-05-17',
        timestamp: 1,
      },
      {
        id: '2',
        type: 'filter-override',
        arxivId: '2511.0001',
        originalVerdict: 'NO',
        newVerdict: 'YES',
        briefingDate: '2026-05-18',
        timestamp: 2,
      },
    ];
    const { pairedOverrides, standaloneComments, standaloneOverrides } =
      pairCommentsWithOverrides(events);
    expect(pairedOverrides).toHaveLength(0);
    expect(standaloneComments).toHaveLength(1);
    expect(standaloneOverrides).toHaveLength(1);
  });
});

describe('renderFeedbackSection — pairing integration', () => {
  const baseTemplate = 'P\n{{profile}}\n\nF\n{{feedback}}';

  it('renders paired override + comments inline in FILTER OVERRIDES, omits paired comments from PER-PAPER COMMENTS', () => {
    const events = [
      {
        id: '1',
        type: 'paper-comment',
        arxivId: '2511.0001',
        text: 'wrong justification',
        briefingDate: '2026-05-17',
        timestamp: 1,
      },
      {
        id: '2',
        type: 'filter-override',
        arxivId: '2511.0001',
        originalVerdict: 'NO',
        newVerdict: 'YES',
        briefingDate: '2026-05-17',
        timestamp: 2,
      },
    ];
    const out = renderSuggestPrompt(baseTemplate, { profile: '', events, briefings: {} });
    expect(out).not.toMatch(/PER-PAPER COMMENTS/);
    expect(out).toMatch(/FILTER OVERRIDES \(1, with rationale/);
    expect(out).toMatch(/overrode NO → YES, with comments:/);
    expect(out).toMatch(/"wrong justification"/);
  });
});

describe('renderFeedbackSection — what each event tells the model', () => {
  const render = (events, briefings) =>
    renderSuggestPrompt('{{profile}}{{notes}}{{feedback}}', { profile: '', events, briefings });
  const override = {
    id: 'o',
    type: 'filter-override',
    arxivId: '2511.0001',
    originalVerdict: 'NO',
    newVerdict: 'YES',
    summary: 'Applies SBI to lensing.',
    justification: 'The profile does not name lensing.',
    briefingDate: '2026-05-17',
    timestamp: 2,
  };
  const comment = {
    id: 'c',
    type: 'paper-comment',
    arxivId: '2511.0001',
    text: 'Core for me.',
    briefingDate: '2026-05-17',
    timestamp: 3,
  };

  it("an override keeps the filter's summary and justification when it has a comment", () => {
    for (const events of [[override], [override, comment]]) {
      const out = render(events);
      expect(out).toContain('  Filter summary: Applies SBI to lensing.');
      expect(out).toContain('  Filter justification: The profile does not name lensing.');
    }
  });

  it('pairs a comment with the override of the same run alone', () => {
    const events = [
      { ...override, runId: 'r1' },
      { ...comment, runId: 'r2' },
    ];
    expect(pairCommentsWithOverrides(events).pairedOverrides).toEqual([]);
  });

  it('lists Gate 3 notes as instructions for one day, apart from general comments', () => {
    const general = { type: 'general-comment', briefingDate: '2026-12-20', timestamp: 1 };
    const out = render([
      { ...general, id: 'g1', text: 'Lead with diffusion today.', origin: 'pre-briefing' },
      { ...general, id: 'g2', text: 'Too much theory.' },
    ]);
    expect(out).toMatch(/GENERAL COMMENTS \(1\):\n- \[f2\] \[2026-12-20\] "Too much theory."/);
    expect(out).toMatch(/INSTRUCTIONS FOR ONE DAY'S BRIEFING \(1\).*\n- \[f1\] .*"Lead with/);
  });

  it('gives every event a handle that citedEventIds maps back to its id', () => {
    const base = { briefingDate: '2026-12-20', timestamp: 1 };
    const events = [
      { ...base, id: 'star', type: 'star', arxivId: '2612.1' },
      { ...base, id: 'dismiss', type: 'dismiss', arxivId: '2612.2' },
      { ...base, id: 'general', type: 'general-comment', text: 't' },
      { ...base, id: 'answer', type: 'answer', question: 'Q?', answer: 'Yes' },
      { ...base, id: 'run', type: 'scoped-feedback', scope: { kind: 'run' }, text: 't' },
      { ...base, id: 'score', type: 'scoped-feedback', scope: { kind: 'score-review' }, text: 't' },
      { ...base, id: 'yes', type: 'scoped-feedback', scope: { kind: 'bucket', bucket: 'YES' } },
      override,
      comment,
      { type: 'rejected-suggestion', edit: { type: 'delete', anchor: 'x' } },
    ];
    const handles = [...render(events).matchAll(/- \[(f\d+)\]/g)].map((m) => m[1]);
    expect(citedEventIds(handles, events).sort()).toEqual(
      events
        .map((e) => e.id)
        .filter(Boolean)
        .sort()
    );
    expect(citedEventIds(['f1', '[f4]', 'f10', 'f99', '2612.2'], events)).toEqual([
      'star',
      'answer',
    ]);
    expect(citedEventIds(undefined, events)).toEqual([]);
  });
});

describe('renderFeedbackSection — previously rejected suggestions (P1-5)', () => {
  const baseTemplate = 'P\n{{profile}}\n\nF\n{{feedback}}';
  const rejected = (type, anchor, content, rationale) => ({
    type: 'rejected-suggestion',
    rationale,
    edit: { type, anchor, content },
    rejectedAt: Date.UTC(2026, 9, 12),
  });

  it('renders every rejected edit type, last, with its date and old rationale', () => {
    const events = [
      {
        type: 'star',
        arxivId: '2504.01234',
        paperTitle: 'T',
        score: 9,
        briefingDate: 'd',
        timestamp: 1,
      },
      rejected('replace', 'galaxy dynamics', 'galaxy and stellar dynamics', 'stars on 2504.0001'),
      rejected('insert', 'Methods:', ' diffusion models.', ''),
      rejected('delete', 'I avoid simulations.', '', 'dismisses on simulation papers'),
    ];
    const out = renderSuggestPrompt(baseTemplate, { profile: 'p', events, briefings: {} });
    expect(out).toMatch(/PREVIOUSLY REJECTED SUGGESTIONS \(3, newest first\)/);
    expect(out).toMatch(/Do not propose them, or an equivalent edit, again/);
    expect(out).toContain(
      '- [2026-10-12] replace "galaxy dynamics" with "galaxy and stellar dynamics" (its rationale was: "stars on 2504.0001")'
    );
    expect(out).toContain('- [2026-10-12] insert after "Methods:": " diffusion models."');
    expect(out).toContain('- [2026-10-12] delete "I avoid simulations."');
    // After the regular feedback sections.
    expect(out.indexOf('STARS (1)')).toBeLessThan(out.indexOf('PREVIOUSLY REJECTED'));
  });

  it('omits the section when nothing was rejected', () => {
    const out = renderSuggestPrompt(baseTemplate, { profile: 'p', events: [], briefings: {} });
    expect(out).not.toMatch(/PREVIOUSLY REJECTED/);
  });
});

describe("renderFeedbackSection — answers to the editor's questions", () => {
  it('renders each answer with its question and the papers that prompted it', () => {
    const out = renderSuggestPrompt('F\n{{feedback}}', {
      profile: 'p',
      events: [
        {
          type: 'answer',
          question: 'Reserve a slot for galaxy formation?',
          answer: 'Yes, reserve a slot',
          evidence: ['2610.21628'],
          briefingDate: '2026-10-17',
          timestamp: 1,
        },
      ],
      briefings: {},
    });
    expect(out).toContain("ANSWERS TO THE EDITOR'S QUESTIONS (1):");
    expect(out).toContain(
      '- [2026-10-17] "Reserve a slot for galaxy formation?" → "Yes, reserve a slot" (asked about 2610.21628)'
    );
  });
});
