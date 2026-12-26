import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  buildWav,
  pcmFromAudioPart,
  pcmSeconds,
  readWav,
  silence,
} from '../../../lib/podcast/wav.js';
import { DEFAULT_MODEL_ID, MODEL_REGISTRY } from '../../../utils/models.js';
import { chapterKey, joinChapters, voiceChapter } from '../../../lib/podcast/voiceChapter.js';
import { estimateEpisodeCost, episodeCost } from '../../../lib/podcast/cost.js';

const RATE = 24000;
const tone = (seconds, value = 1000) => {
  const pcm = silence(seconds, RATE);
  for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(value, i);
  return pcm;
};

describe('wav', () => {
  it('round-trips samples and rate', () => {
    const pcm = tone(0.1);
    const back = readWav(buildWav(pcm, RATE));
    expect(back.sampleRate).toBe(RATE);
    expect(back.pcm.equals(pcm)).toBe(true);
  });

  it('skips chunks it does not know, padded ones included', () => {
    const wav = buildWav(tone(0.01), RATE);
    const list = Buffer.concat([Buffer.from('LIST\x03\0\0\0abc\0', 'latin1')]);
    const withList = Buffer.concat([wav.subarray(0, 36), list, wav.subarray(36)]);
    expect(readWav(withList).pcm.equals(tone(0.01))).toBe(true);
  });

  it('reads a streamed file whose data size is a placeholder', () => {
    const wav = buildWav(tone(0.01), RATE);
    wav.writeUInt32LE(0xffffffff, 40);
    expect(readWav(wav).pcm.length).toBe(tone(0.01).length);
  });

  it('refuses stereo and files without audio', () => {
    const stereo = buildWav(tone(0.01), RATE);
    stereo.writeUInt16LE(2, 22);
    expect(() => readWav(stereo)).toThrow(/16-bit mono/);
    expect(() => readWav(Buffer.from('RIFF\0\0\0\0WAVE', 'latin1'))).toThrow(/no audio/);
  });

  it('reads bare PCM by its MIME type and refuses anything else', () => {
    const data = tone(0.01).toString('base64');
    expect(pcmFromAudioPart({ data, mimeType: 'audio/L16;rate=16000' }).sampleRate).toBe(16000);
    expect(() => pcmFromAudioPart({ data, mimeType: 'audio/mpeg' })).toThrow(/audio\/mpeg/);
  });
});

describe('joinChapters', () => {
  it('keeps every chapter whole and reports where each one starts', () => {
    const { wav, starts, seconds } = joinChapters([
      buildWav(tone(1), RATE),
      buildWav(tone(2), RATE),
    ]);
    expect(starts).toEqual([0, 1.8]);
    expect(seconds).toBeCloseTo(3.8);
    const { pcm } = readWav(wav);
    expect(pcmSeconds(pcm, RATE)).toBeCloseTo(3.8);
    expect(pcm.readInt16LE(Math.round(1.4 * RATE) * 2)).toBe(0); // in the pause
    expect(pcm.readInt16LE(Math.round(2.5 * RATE) * 2)).toBe(1000);
  });

  it('refuses chapters at different sample rates', () => {
    expect(() => joinChapters([buildWav(tone(0.1), 24000), buildWav(tone(0.1), 16000)])).toThrow(
      /different sample rates/
    );
  });
});

const chapter = {
  title: 'One',
  paperIds: ['2612.27730'],
  turns: [
    { speaker: 'A', text: 'See [[2612.27730]].' },
    { speaker: 'B', text: 'Why?' },
  ],
};
const service = { provider: 'google', model: 'gemini-3.8-flash-tts', apiKey: 'k' };
const options = { voices: { A: 'Kore', B: 'Charon' }, service };

const speechOf = (seconds) => ({
  content: {
    parts: [
      {
        inlineData: {
          mimeType: 'audio/wav',
          data: buildWav(tone(seconds), RATE).toString('base64'),
        },
      },
    ],
  },
});
const speechReply = (extra = {}) => ({
  ok: true,
  json: async () => ({
    candidates: [
      {
        ...speechOf(4),
        finishReason: 'STOP',
        ...extra,
      },
    ],
    usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 34 },
  }),
});
const errorReply = (status, body = {}) => ({
  ok: false,
  status,
  headers: new Headers(),
  text: async () => JSON.stringify(body),
});
const quota = (retryDelay) =>
  errorReply(429, {
    error: { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay }] },
  });

describe('voiceChapter', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends one tagged part per turn, with IDs in words and one voice per host', async () => {
    const fetchMock = vi.fn(async () => speechReply());
    vi.stubGlobal('fetch', fetchMock);
    const { wav, usage } = await voiceChapter(chapter, options);
    expect(usage).toEqual({ tokensIn: 12, tokensOut: 34 });
    expect(readWav(wav).pcm.length).toBe(tone(4).length);

    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toMatch(/v1beta\/models\/gemini-3\.8-flash-tts:generateContent$/);
    expect(request.headers['x-goog-api-key']).toBe('k');
    const body = JSON.parse(request.body);
    expect(body.contents[0].parts.map((p) => [p.speech_metadata.speaker, p.text])).toEqual([
      ['A', 'See archive twenty-six twelve, dot, two seven seven three zero.'],
      ['B', 'Why?'],
    ]);
    expect(body.generationConfig.responseModalities).toEqual(['AUDIO']);
    const { speakerVoiceConfigs } = body.generationConfig.speechConfig.multiSpeakerVoiceConfig;
    expect(
      speakerVoiceConfigs.map((c) => [c.speaker, c.voiceConfig.prebuiltVoiceConfig.voiceName])
    ).toEqual([
      ['A', 'Kore'],
      ['B', 'Charon'],
    ]);
  });

  it('waits out a short rate limit for as long as Google asks', async () => {
    const replies = [quota('23s'), speechReply()];
    vi.stubGlobal('fetch', async () => replies.shift());
    const sleep = vi.fn(async () => {});
    await voiceChapter(chapter, { ...options, sleep });
    expect(sleep).toHaveBeenCalledExactlyOnceWith(23_000);
  });

  it('gives a long limit straight back, and stops after four tries', async () => {
    const sleep = vi.fn(async () => {});
    const fetchMock = vi.fn(async () => quota('3600s'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(voiceChapter(chapter, { ...options, sleep })).rejects.toThrow('429');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockImplementation(async () => errorReply(503));
    await expect(voiceChapter(chapter, { ...options, sleep })).rejects.toThrow('503');
    expect(fetchMock).toHaveBeenCalledTimes(1 + 4);
  });

  it('refuses audio that was cut off, blocked, or missing, without asking again', async () => {
    const sleep = vi.fn();
    const attempt = (reply) => {
      const fetchMock = vi.fn(async () => reply);
      vi.stubGlobal('fetch', fetchMock);
      return { fetchMock, result: voiceChapter(chapter, { ...options, sleep }) };
    };
    for (const [reply, message] of [
      [speechReply({ finishReason: 'MAX_TOKENS' }), /before the speech was finished/],
      [speechReply({ finishReason: 'SAFETY' }), /declined/],
      [speechReply({ content: { parts: [] } }), /no audio/],
      [speechReply(speechOf(0.5)), /Only 1 s of audio came back for about 4 s of text/],
    ]) {
      const { fetchMock, result } = attempt(reply);
      await expect(result).rejects.toThrow(message);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });
});

describe('voiceChapter with another speech service', () => {
  afterEach(() => vi.unstubAllGlobals());

  const own = {
    voices: { A: 'af_heart', B: 'am_michael' },
    service: { provider: 'own-service', baseUrl: 'http://localhost:8880/v1', model: 'kokoro' },
  };
  const lively = {
    ...chapter,
    turns: [
      { speaker: 'A', text: '<laugh> See |right| [[2612.27730]].' },
      { speaker: 'B', text: '|Right|.' },
      { speaker: 'B', text: 'Why?' },
    ],
  };
  const audioReply = (data, type = 'audio/pcm') =>
    new Response(data, { headers: type ? { 'content-type': type } : {} });

  it('voices one turn at a time in plain words, with a short gap between turns', async () => {
    const fetchMock = vi.fn(async () => audioReply(tone(2)));
    vi.stubGlobal('fetch', fetchMock);
    const { wav, usage } = await voiceChapter(lively, own);

    expect(usage).toEqual({ tokensIn: 0, tokensOut: 0 });
    expect(readWav(wav).pcm.equals(Buffer.concat([tone(2), silence(0.3, RATE), tone(2)]))).toBe(
      true
    );
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(
      Array(2).fill('http://localhost:8880/v1/audio/speech')
    );
    expect(fetchMock.mock.calls.map(([, request]) => JSON.parse(request.body))).toEqual([
      {
        model: 'kokoro',
        voice: 'af_heart',
        input: 'See archive twenty-six twelve, dot, two seven seven three zero.',
        response_format: 'pcm',
      },
      { model: 'kokoro', voice: 'am_michael', input: 'Why?', response_format: 'pcm' },
    ]);
    expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty('Authorization');
  });

  it('accepts a short line that was spoken quickly', async () => {
    vi.stubGlobal('fetch', async () => audioReply(tone(1.49)));
    const quick = { ...chapter, turns: [{ speaker: 'A', text: 'So how do we get out of it?' }] };
    const { wav } = await voiceChapter(quick, own);
    expect(readWav(wav).pcm.length).toBe(tone(1.49).length);
  });

  it('sends the key when there is one', async () => {
    const fetchMock = vi.fn(async () => audioReply(tone(2)));
    vi.stubGlobal('fetch', fetchMock);
    await voiceChapter(chapter, { ...own, service: { ...own.service, apiKey: 'secret' } });
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer secret');
  });

  it.each([
    ['a WAV file', () => audioReply(buildWav(tone(2), RATE), 'audio/wav')],
    ['no type', () => audioReply(tone(2), '')],
    ['a stray last byte', () => audioReply(Buffer.concat([tone(2), Buffer.alloc(1)]))],
  ])('reads %s', async (_, reply) => {
    vi.stubGlobal('fetch', async () => reply());
    const { wav } = await voiceChapter(chapter, own);
    expect(readWav(wav).pcm.length).toBe(tone(2).length * 2 + silence(0.3, RATE).length);
  });

  it('keeps the rate named in the type, and refuses two rates in one chapter', async () => {
    const at16k = () => audioReply(tone(2), 'audio/pcm; rate=16000');
    vi.stubGlobal('fetch', async () => at16k());
    const { wav } = await voiceChapter(chapter, own);
    expect(readWav(wav).sampleRate).toBe(16000);

    const replies = [at16k(), audioReply(tone(2))];
    vi.stubGlobal('fetch', async () => replies.shift());
    await expect(voiceChapter(chapter, own)).rejects.toThrow(/different sample rates/);
  });

  it.each([
    ['a compressed format', () => audioReply('ID3', 'audio/mpeg'), /audio\/mpeg/],
    ['nothing', () => audioReply(''), /no audio/],
    ['a stray byte', () => audioReply('x'), /part of it is missing/],
    ['a turn cut short', () => audioReply(tone(0.1)), /part of it is missing/],
    ['an error', () => new Response('no such voice', { status: 400 }), /speech service.*400/],
    [
      'silence on the line',
      () => {
        throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
      },
      /no answer from the speech service at http:\/\/localhost:8880.*ECONNREFUSED/,
    ],
  ])('explains %s', async (_, reply, message) => {
    vi.stubGlobal('fetch', async () => reply());
    await expect(voiceChapter(chapter, own)).rejects.toThrow(message);
  });
});

it('chapterKey changes with the words, the voices, and the model', () => {
  const key = chapterKey(chapter, options);
  expect(chapterKey(structuredClone(chapter), options)).toBe(key);
  const changed = [
    chapterKey({ ...chapter, turns: chapter.turns.slice(0, 1) }, options),
    chapterKey(chapter, { ...options, voices: { A: 'Charon', B: 'Kore' } }),
    chapterKey(chapter, {
      ...options,
      service: { ...service, model: 'gemini-3.8-flash-lite-tts' },
    }),
    chapterKey(chapter, { ...options, service: { ...service, baseUrl: 'http://x' } }),
  ];
  expect(new Set([key, ...changed]).size).toBe(5);
  expect(chapterKey(chapter, { ...options, service: { ...service, apiKey: 'new' } })).toBe(key);
});

describe('episode cost', () => {
  afterEach(() => vi.useRealTimers());

  it('prices the voices at 25 tokens a second, before and after the January change', () => {
    const saved = {
      textModel: DEFAULT_MODEL_ID,
      textUsage: { tokensIn: 0, tokensOut: 0 },
      speechModel: 'gemini-3.8-flash-tts',
      speechUsage: { tokensIn: 0, tokensOut: 600 * 25 },
    };
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-31T12:00:00Z'));
    expect(episodeCost(saved)).toBeCloseTo(0.135);
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'));
    expect(episodeCost(saved)).toBeCloseTo(0.27);
  });

  it('is null when a price is unknown', () => {
    const args = { length: 'default', paperCount: 5, speechModel: 'gemini-3.8-flash-tts' };
    expect(estimateEpisodeCost({ ...args, textModel: 'no-such-model' })).toBeNull();
    expect(estimateEpisodeCost({ ...args, textModel: DEFAULT_MODEL_ID })).toBeGreaterThan(0);
  });

  it('charges a longer script to the text model too', () => {
    const extra = (textModel) => {
      const [short, long] = ['short', 'long'].map((length) =>
        estimateEpisodeCost({
          length,
          paperCount: 5,
          textModel,
          speechModel: 'gemini-3.8-flash-tts',
        })
      );
      return long - short;
    };
    expect(extra('claude-opus-5.5')).toBeGreaterThan(extra('claude-haiku-5.5'));
  });

  it("prices Anthropic's cached input, and leaves the others' alone", () => {
    const cost = (textModel) =>
      episodeCost({
        textModel,
        textUsage: { tokensIn: 0, tokensOut: 0, cacheCreateTok: 4e6, cacheReadTok: 1e7 },
        speechModel: 'gemini-3.8-flash-tts',
        speechUsage: { tokensIn: 0, tokensOut: 0 },
      });
    expect(cost('claude-haiku-4.5')).toBeCloseTo(
      6 * MODEL_REGISTRY['claude-haiku-4.5'].inputPerMTok
    );
    expect(cost(DEFAULT_MODEL_ID)).toBe(0);
  });
});
