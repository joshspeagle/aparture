// Voices chapters and joins them into an episode. Server-only.

import { callModel } from '../llm/callModel.js';
import { hashInput } from '../llm/hash.js';
import { withRetries } from '../llm/withRetries.js';
import { WORDS_PER_MINUTE } from '../notebooklm/podcastLength.js';
import { countSpokenWords } from './script.js';
import { toPlainSpokenText, toSpokenText } from './speakableId.js';
import { buildWav, pcmFromAudioPart, pcmSeconds, readWav, silence } from './wav.js';

const HOST_STYLE = 'a researcher talking to a colleague: clear, engaged, unhurried';
const CHAPTER_GAP_SECONDS = 0.8;
const TURN_GAP_SECONDS = 0.3;

// The requests that voice a chapter. Google reads a whole chapter as a
// conversation. Other services read one voice at a time, in plain words.
function speechRequests({ turns }, { voices, service }) {
  if (service.provider === 'google') {
    const all = turns.map((t) => ({
      speaker: t.speaker,
      text: toSpokenText(t.text),
      style: HOST_STYLE,
    }));
    return [{ turns: all, voices }];
  }
  return turns
    .map((t) => ({ speaker: t.speaker, text: toPlainSpokenText(t.text) }))
    .filter((t) => /[\p{L}\p{N}]/u.test(t.text)) // a turn may hold only a reaction
    .map((turn) => ({ turns: [turn], voices }));
}

/** Identifies a chapter's audio by everything that shapes it. */
export function chapterKey(chapter, sound) {
  const { apiKey: _, ...service } = sound.service;
  return hashInput({ requests: speechRequests(chapter, sound), service });
}

// Speaking rates vary, but audio under half the expected length means that
// part of the text was never spoken. A few short words can go by faster than
// that, so a second is allowed on top.
function assertComplete(turns, seconds) {
  const expected = (countSpokenWords(turns) / WORDS_PER_MINUTE) * 60;
  if (seconds < Math.max(0.1, expected / 2 - 1)) {
    throw new Error(
      `Only ${Math.round(seconds)} s of audio came back for about ${Math.round(expected)} s of text, so part of it is missing. Trying again may be billed again.`
    );
  }
}

// Join audio parts with a gap between them. `starts` holds where each part
// begins, in seconds.
function joinAudio(parts, gapSeconds) {
  const { sampleRate } = parts[0];
  if (parts.some((p) => p.sampleRate !== sampleRate)) {
    throw new Error('the speech came back at different sample rates');
  }
  const gap = silence(gapSeconds, sampleRate);
  const pieces = [];
  const starts = [];
  let at = 0;
  parts.forEach(({ pcm }, i) => {
    if (i > 0) {
      pieces.push(gap);
      at += pcmSeconds(gap, sampleRate);
    }
    starts.push(at);
    pieces.push(pcm);
    at += pcmSeconds(pcm, sampleRate);
  });
  return { pcm: Buffer.concat(pieces), sampleRate, starts, seconds: at };
}

/** @returns {Promise<{ wav: Buffer, usage: {tokensIn: number, tokensOut: number} }>} */
export async function voiceChapter(chapter, { voices, service, sleep }) {
  const said = [];
  const usage = { tokensIn: 0, tokensOut: 0 };
  // One at a time: the service may be a small model on the reader's computer.
  for (const speech of speechRequests(chapter, { voices, service })) {
    const reply = await withRetries(() => callModel({ ...service, speech }), sleep);
    const audio = joinAudio(reply.audio.map(pcmFromAudioPart), 0);
    assertComplete(speech.turns, audio.seconds);
    said.push(audio);
    usage.tokensIn += reply.tokensIn;
    usage.tokensOut += reply.tokensOut;
  }
  const { pcm, sampleRate } = joinAudio(said, TURN_GAP_SECONDS);
  return { wav: buildWav(pcm, sampleRate), usage };
}

/**
 * Join voiced chapters with a short pause between them.
 *
 * @param {Buffer[]} wavs one WAV per chapter, in order
 * @returns {{ wav: Buffer, starts: number[], seconds: number }} `starts` holds
 *   where each chapter begins, in seconds
 */
export function joinChapters(wavs) {
  const { pcm, sampleRate, starts, seconds } = joinAudio(wavs.map(readWav), CHAPTER_GAP_SECONDS);
  return { wav: buildWav(pcm, sampleRate), starts, seconds };
}
