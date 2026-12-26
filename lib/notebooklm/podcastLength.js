// Podcast length as three presets rather than a minute count. Gemini
// Notebook's own length option (Shorter / Default / Longer) decides the
// final length more than any target in the focus prompt does, so a minute
// picker promised a precision the audio never had. Each preset names the
// notebook option to pick and the depth that fits its range: `deepPace` and
// `briefPace` for the notebook, `episode*` for the episodes Aparture makes.
// How many papers the notebook covers is in prompts/notebooklm-discussion-guide.md.

export const PODCAST_LENGTHS = {
  short: {
    label: 'Short',
    range: '5–8 minutes',
    minMinutes: 5,
    maxMinutes: 8,
    notebookOption: 'Shorter',
    deepPace: 'about 90 seconds',
    briefPace: 'about 20 seconds',
    episodeThemes: 'one or two',
    episodePapers: '2 or 3 papers',
    episodeLeadPace: 'about 2 minutes',
  },
  default: {
    label: 'Default',
    range: '10–15 minutes',
    minMinutes: 10,
    maxMinutes: 15,
    notebookOption: 'Default',
    deepPace: 'about 2 minutes',
    briefPace: 'about 30 seconds',
    episodeThemes: 'two or three',
    episodePapers: '4 to 6 papers',
    episodeLeadPace: 'about 3 minutes',
  },
  long: {
    label: 'Long',
    range: '20–30 minutes',
    minMinutes: 20,
    maxMinutes: 30,
    notebookOption: 'Longer',
    deepPace: '2 to 3 minutes',
    briefPace: 'about 30 seconds',
    episodeThemes: 'three or four',
    episodePapers: '8 to 11 papers',
    episodeLeadPace: '4 to 5 minutes',
  },
};

export const PODCAST_LENGTH_IDS = Object.keys(PODCAST_LENGTHS);
export const DEFAULT_PODCAST_LENGTH = 'default';

// ~150 spoken words per minute at conversational pace.
export const WORDS_PER_MINUTE = 150;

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
