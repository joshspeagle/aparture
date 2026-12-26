// Voices chapters and joins them into an episode. Server-only.

import { callModel } from '../llm/callModel.js';
import { hashInput } from '../llm/hash.js';
import { FAILURE_CODES, ProviderError, unusableReply } from '../llm/ProviderError.js';
import { WORDS_PER_MINUTE } from '../notebooklm/podcastLength.js';
import { countSpokenWords } from './script.js';
import { toPlainSpokenText, toSpokenText } from './speakableId.js';
import { buildWav, pcmFromAudioPart, pcmSeconds, readWav, silence } from './wav.js';

const HOST_STYLE = 'a researcher talking to a colleague: clear, engaged, unhurried';
const CHAPTER_GAP_SECONDS = 0.8;
const TURN_GAP_SECONDS = 0.3;

// Google reads a whole chapter as a conversation. Other services read one
// voice at a time, in plain words.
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

/**
 * The requests that voice a chapter, in order. `key` identifies the audio of
 * each by everything that shapes it.
 *
 * @returns {Array<{ key: string, speech: Object }>}
 */
export function chapterParts(chapter, sound) {
  const { apiKey: _, ...service } = sound.service;
  return speechRequests(chapter, sound).map((speech) => ({
    key: hashInput({ speech, service }),
    speech,
  }));
}

// Speaking rates vary, but audio under half the expected length means that
// part of the text was never spoken. A few short words can go by faster than
// that, so a second is allowed on top.
function assertComplete(provider, turns, seconds) {
  const expected = (countSpokenWords(turns) / WORDS_PER_MINUTE) * 60;
  if (seconds < Math.max(0.1, expected / 2 - 1)) {
    throw new ProviderError({
      provider,
      status: 502,
      code: FAILURE_CODES.OUTPUT_TRUNCATED,
      message: `Only ${Math.round(seconds)} s of audio came back for about ${Math.round(expected)} s of text, so part of it is missing. Trying again may be billed again.`,
    });
  }
}

// Join audio with a gap between the pieces. `starts` holds where each piece
// begins, in seconds.
function joinAudio(audio, gapSeconds) {
  const { sampleRate } = audio[0];
  if (audio.some((a) => a.sampleRate !== sampleRate)) {
    throw new Error('the speech came back at different sample rates');
  }
  const gap = silence(gapSeconds, sampleRate);
  const pieces = [];
  const starts = [];
  let at = 0;
  audio.forEach(({ pcm }, i) => {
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

/**
 * Send one request from chapterParts.
 *
 * @returns {Promise<{ wav: Buffer, usage: {tokensIn: number, tokensOut: number} }>}
 */
export async function voicePart({ speech }, service) {
  const { audio, tokensIn, tokensOut } = await callModel({ ...service, speech });
  let joined;
  try {
    joined = joinAudio(audio.map(pcmFromAudioPart), 0);
  } catch (err) {
    throw unusableReply(service.provider, err.message);
  }
  assertComplete(service.provider, speech.turns, joined.seconds);
  return { wav: buildWav(joined.pcm, joined.sampleRate), usage: { tokensIn, tokensOut } };
}

/**
 * Join voiced chapters, with a short pause between turns that were voiced
 * apart and a longer one between chapters.
 *
 * @param {Buffer[][]} chapters the WAVs of each chapter's parts, in order
 * @returns {{ wav: Buffer, starts: number[], seconds: number }} `starts` holds
 *   where each chapter begins, in seconds
 */
export function joinChapters(chapters) {
  const { pcm, sampleRate, starts, seconds } = joinAudio(
    chapters.map((wavs) => joinAudio(wavs.map(readWav), TURN_GAP_SECONDS)),
    CHAPTER_GAP_SECONDS
  );
  return { wav: buildWav(pcm, sampleRate), starts, seconds };
}
