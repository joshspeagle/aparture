import { describe, it, expect } from 'vitest';
import { buildFocusPrompt } from '../../../lib/notebooklm/buildFocusPrompt.js';

describe('buildFocusPrompt', () => {
  it('states the preset and its range and describes the commute/paper-flagging framing', () => {
    const prompt = buildFocusPrompt('default');
    expect(prompt).toContain('Target length: Default, about 10–15 minutes');
    expect(prompt).toContain('1,500–2,250 words');
    expect(prompt.toLowerCase()).toMatch(/commute|flag|audio substitute/);
    expect(prompt).toContain('arXiv ID');
  });

  it('points the notebook at the uploaded sources', () => {
    const prompt = buildFocusPrompt('default');
    expect(prompt).toContain('discussion-guide.md');
    expect(prompt).toContain('briefing.md');
  });

  it('sets the pace for the preset, and leaves the choice of papers to the outline', () => {
    expect(buildFocusPrompt('short')).toContain('must-cite papers, about 90 seconds each');
    const longPrompt = buildFocusPrompt('long');
    expect(longPrompt).toContain('must-cite papers, 2 to 3 minutes each');
    expect(longPrompt).toContain('Target length: Long, about 20–30 minutes');
    // A second rule for choosing papers would contradict the outline.
    for (const id of ['short', 'default', 'long']) {
      expect(buildFocusPrompt(id)).not.toMatch(/\/10|\d+-\d+ (themes|papers)/);
    }
  });

  it('maps a minute count from an older session onto a preset', () => {
    expect(buildFocusPrompt(5)).toBe(buildFocusPrompt('short'));
    expect(buildFocusPrompt(20)).toBe(buildFocusPrompt('default'));
    expect(buildFocusPrompt(30)).toBe(buildFocusPrompt('long'));
  });
});
