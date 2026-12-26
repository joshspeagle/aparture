// Voices chapters and joins them into an episode. Server-only.

import { callModel } from '../llm/callModel.js';
import { hashInput } from '../llm/hash.js';
import { FAILURE_CODES, ProviderError, unusableReply } from '../llm/ProviderError.js';
import { WORDS_PER_MINUTE } from '../notebooklm/podcastLength.js';
import { countSpokenWords } from './script.js';
import { toSpokenText } from './speakableId.js';
import { buildWav, pcmFromAudioPart, pcmSeconds, readWav, silence } from './wav.js';

const HOST_STYLE = 'a researcher talking to a colleague: clear, engaged, unhurried';
const CHAPTER_GAP_SECONDS = 0.8;

const speechFor = (chapter, voices) => ({
  turns: chapter.turns.map((t) => ({
    speaker: t.speaker,
    text: toSpokenText(t.text),
    style: HOST_STYLE,
  })),
  voices,
});

/** Identifies a chapter's audio by everything that shapes it. */
export const chapterKey = (chapter, { voices, model }) =>
  hashInput({ speech: speechFor(chapter, voices), model });

// Speaking rates vary, but audio under half the expected length means that
// part of the chapter was never spoken.
function assertComplete(chapter, seconds) {
  const expected = (countSpokenWords(chapter.turns) / WORDS_PER_MINUTE) * 60;
  if (seconds < expected / 2) {
    throw new ProviderError({
      provider: 'google',
      status: 502,
      code: FAILURE_CODES.OUTPUT_TRUNCATED,
      message: `Google returned ${Math.round(seconds)} s of audio for a chapter of about ${Math.round(expected)} s, so part of it is missing. Trying again is billed again.`,
    });
  }
}

/** @returns {Promise<{ wav: Buffer, usage: {tokensIn: number, tokensOut: number} }>} */
export async function voiceChapter(chapter, { voices, model, apiKey }) {
  const input = { provider: 'google', model, apiKey, speech: speechFor(chapter, voices) };
  const { audio, tokensIn, tokensOut } = await callModel(input);
  let parts;
  try {
    parts = audio.map(pcmFromAudioPart);
  } catch (err) {
    throw unusableReply('google', err.message);
  }
  const { sampleRate } = parts[0];
  if (parts.some((p) => p.sampleRate !== sampleRate)) {
    throw unusableReply('google', 'Google returned audio at more than one sample rate');
  }
  const pcm = Buffer.concat(parts.map((p) => p.pcm));
  assertComplete(chapter, pcmSeconds(pcm, sampleRate));
  return { wav: buildWav(pcm, sampleRate), usage: { tokensIn, tokensOut } };
}

/**
 * Join voiced chapters with a short pause between them.
 *
 * @param {Buffer[]} wavs one WAV per chapter, in order
 * @returns {{ wav: Buffer, starts: number[], seconds: number }} `starts` holds
 *   where each chapter begins, in seconds
 */
export function joinChapters(wavs) {
  const chapters = wavs.map(readWav);
  const { sampleRate } = chapters[0];
  if (chapters.some((c) => c.sampleRate !== sampleRate)) {
    throw new Error('chapters were voiced at different sample rates');
  }
  const pieces = [];
  const starts = [];
  let at = 0;
  chapters.forEach(({ pcm }, i) => {
    if (i > 0) {
      const gap = silence(CHAPTER_GAP_SECONDS, sampleRate);
      pieces.push(gap);
      at += pcmSeconds(gap, sampleRate);
    }
    starts.push(at);
    pieces.push(pcm);
    at += pcmSeconds(pcm, sampleRate);
  });
  return { wav: buildWav(Buffer.concat(pieces), sampleRate), starts, seconds: at };
}
