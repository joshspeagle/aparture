// Voices chapters and joins them into an episode. Server-only.

import { callModel } from '../llm/callModel.js';
import { hashInput } from '../llm/hash.js';
import { FAILURE_CODES, ProviderError, unusableReply } from '../llm/ProviderError.js';
import { WORDS_PER_MINUTE } from '../notebooklm/podcastLength.js';
import { countSpokenWords } from './script.js';
import { toPlainSpokenText, toSpokenText, toTaggedSpokenText } from './speakableId.js';
import { buildWav, pcmFromAudioPart, pcmSeconds, readWav, silence } from './wav.js';

const HOST_STYLE = 'a researcher talking to a colleague: clear, engaged, unhurried';
const CHAPTER_GAP_SECONDS = 0.8;
const TURN_GAP_SECONDS = 0.3;

// The most text that ElevenLabs takes in one dialogue request.
const MAX_DIALOGUE_CHARACTERS = 2000;

// A turn may hold nothing but a reaction, which only Google performs.
const hasWords = (text) => /[\p{L}\p{N}]/u.test(text);
const spokenTurns = (turns, toText) =>
  turns
    .filter((t) => hasWords(toPlainSpokenText(t.text)))
    .map((t) => ({ speaker: t.speaker, text: toText(t.text) }));

// The longest piece that fits: all that is left, up to a sentence's end, up to
// the end of a word, or, for text without spaces, as much as fits.
const FITTING = `.{1,${MAX_DIALOGUE_CHARACTERS}}`;
const DIALOGUE_PIECE = new RegExp(
  `${FITTING}$|${FITTING}(?<=[.?!…])(?=\\s)|${FITTING}(?=\\s)|${FITTING}`,
  'gsu'
);

// ElevenLabs' tags for sounds are not words.
const withoutTags = (text) => text.replace(/\[[^\]]*\]/g, ' ');

function dialogues(turns) {
  const requests = [];
  let room = 0;
  for (const { speaker, text } of spokenTurns(turns, toTaggedSpokenText)) {
    for (const [piece] of text.matchAll(DIALOGUE_PIECE)) {
      if (!hasWords(withoutTags(piece))) continue;
      if (piece.length > room) {
        requests.push([]);
        room = MAX_DIALOGUE_CHARACTERS;
      }
      requests.at(-1).push({ speaker, text: piece.trim() });
      room -= piece.length;
    }
  }
  return requests;
}

// How each provider takes a chapter: the turns of each request, in order.
const REQUESTS = {
  // The whole chapter as one conversation.
  google: (turns) => [
    turns.map((t) => ({ speaker: t.speaker, text: toSpokenText(t.text), style: HOST_STYLE })),
  ],
  // As much of the conversation as fits.
  elevenlabs: dialogues,
  // One voice at a time, in plain words.
  'speech-service': (turns) => spokenTurns(turns, toPlainSpokenText).map((turn) => [turn]),
};

/**
 * The requests that voice a chapter, in order. `key` identifies the audio of
 * each by everything that shapes it.
 *
 * @returns {Array<{ key: string, speech: Object }>}
 */
export function chapterParts(chapter, { voices, service: { apiKey: _, ...service } }) {
  return REQUESTS[service.provider](chapter.turns).map((turns) => {
    const speech = { turns, voices };
    return { key: hashInput({ speech, service }), speech };
  });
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
 * @returns {Promise<{ wav: Buffer,
 *   usage: {tokensIn: number, tokensOut: number, characters: number} }>}
 */
export async function voicePart({ speech }, service) {
  const { audio, tokensIn, tokensOut } = await callModel({ ...service, speech });
  let joined;
  try {
    joined = joinAudio(audio.map(pcmFromAudioPart), 0);
  } catch (err) {
    throw unusableReply(service.provider, err.message);
  }
  const words = speech.turns.map((t) => ({ text: withoutTags(t.text) }));
  assertComplete(service.provider, words, joined.seconds);
  const characters = speech.turns.reduce((n, t) => n + t.text.length, 0);
  return {
    wav: buildWav(joined.pcm, joined.sampleRate),
    usage: { tokensIn, tokensOut, characters },
  };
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
