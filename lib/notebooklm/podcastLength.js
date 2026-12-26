// Podcast length as three presets rather than a minute count. Gemini
// Notebook's own length option (Shorter / Default / Longer) decides the
// final length more than any target in the focus prompt does, so a minute
// picker promised a precision the audio never had. The presets are in the
// skill's lengths.json, which the skill reads too: each names the notebook
// option to pick, and how many themes and papers fit its range.

import settings from '../../.claude/skills/aparture/podcast/lengths.json' with { type: 'json' };

export const PODCAST_LENGTHS = Object.fromEntries(
  Object.entries(settings.lengths).map(([id, preset]) => [
    id,
    { ...preset, range: `${preset.minMinutes}–${preset.maxMinutes} minutes` },
  ])
);

export const PODCAST_LENGTH_IDS = Object.keys(PODCAST_LENGTHS);
export const DEFAULT_PODCAST_LENGTH = 'default';

// Spoken words per minute at conversational pace.
export const WORDS_PER_MINUTE = settings.wordsPerMinute;

// Google's speech models return at most 16,384 tokens a request, 10.9 minutes.
// Each chapter is one request, and one that is cut off can't be finished by
// asking again, so the limit leaves room for a slow voice.
export const MAX_CHAPTER_WORDS = settings.maxChapterWords;

/**
 * A preset id from whatever was stored. Saved sessions from before the
 * presets hold a minute count (5, 10, 15, 20 or 30); 20 was the old default
 * and maps to Default.
 */
export function resolvePodcastLength(value) {
  if (typeof value === 'string' && PODCAST_LENGTHS[value]) return value;
  const minutes = Number(value);
  if (Number.isFinite(minutes) && minutes > 0) {
    if (minutes <= 8) return 'short';
    if (minutes <= 20) return 'default';
    return 'long';
  }
  return DEFAULT_PODCAST_LENGTH;
}

export function podcastLengthInfo(value) {
  const id = resolvePodcastLength(value);
  return { id, ...PODCAST_LENGTHS[id] };
}

/** The spoken-word range of a length preset. */
export function wordBudget(length) {
  const { minMinutes, maxMinutes } = podcastLengthInfo(length);
  return { min: minMinutes * WORDS_PER_MINUTE, max: maxMinutes * WORDS_PER_MINUTE };
}
