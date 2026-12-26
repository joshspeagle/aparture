import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  buildWav,
  pcmFromAudioPart,
  pcmSeconds,
  readWav,
  silence,
} from '../../../lib/podcast/wav.js';
import { providerPost } from '../../../lib/llm/providerPost.js';
import { DEFAULT_MODEL_ID, MODEL_REGISTRY } from '../../../utils/models.js';
import { chapterParts, joinChapters, voicePart } from '../../../lib/podcast/voiceChapter.js';
import { estimateEpisodeCost, episodeCost } from '../../../lib/podcast/cost.js';

vi.mock('../../../lib/llm/providerPost.js', () => ({ providerPost: vi.fn() }));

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
      [buildWav(tone(1), RATE)],
      [buildWav(tone(2), RATE)],
    ]);
    expect(starts).toEqual([0, 1.8]);
    expect(seconds).toBeCloseTo(3.8);
    const { pcm } = readWav(wav);
    expect(pcmSeconds(pcm, RATE)).toBeCloseTo(3.8);
    expect(pcm.readInt16LE(Math.round(1.4 * RATE) * 2)).toBe(0); // in the pause
    expect(pcm.readInt16LE(Math.round(2.5 * RATE) * 2)).toBe(1000);
  });

  it('refuses chapters at different sample rates', () => {
    expect(() =>
      joinChapters([[buildWav(tone(0.1), 24000)], [buildWav(tone(0.1), 16000)]])
    ).toThrow(/different sample rates/);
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
const mp3 = { content: { parts: [{ inlineData: { mimeType: 'audio/mpeg', data: 'SUQz' } }] } };

// Voices a chapter as /api/podcast-speech does, without the saving in between.
async function voiceChapter(chapter, sound) {
  const wavs = [];
  let usage;
  for (const part of chapterParts(chapter, sound)) {
    const voiced = await voicePart(part, sound.service);
    wavs.push(voiced.wav);
    usage = voiced.usage;
  }
  return { wav: joinChapters([wavs]).wav, usage };
}

describe('voicing with Google', () => {
  it('sends one tagged part per turn, with IDs in words and one voice per host', async () => {
    const fetchMock = vi.fn(async () => speechReply());
    providerPost.mockImplementation(fetchMock);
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

  it.each([
    ['cut off', { finishReason: 'MAX_TOKENS' }, { code: 'OUTPUT_TRUNCATED' }],
    ['stopped for no given reason', { finishReason: 'OTHER' }, { code: 'UNUSABLE_REPLY' }],
    ['blocked', { finishReason: 'SAFETY' }, { name: 'RefusalError' }],
    ['missing', { content: { parts: [] } }, { code: 'UNUSABLE_REPLY' }],
    ['shorter than its text', speechOf(0.5), { code: 'OUTPUT_TRUNCATED' }],
    ['in a format it cannot read', mp3, { code: 'UNUSABLE_REPLY' }],
  ])('refuses audio that is %s, and says whether to ask again', async (_, reply, error) => {
    providerPost.mockImplementation(async () => speechReply(reply));
    await expect(voiceChapter(chapter, options)).rejects.toMatchObject(error);
  });
});

describe('voicing with another speech service', () => {
  const own = {
    voices: { A: 'af_heart', B: 'am_michael' },
    service: { provider: 'speech-service', baseUrl: 'http://localhost:8880/v1', model: 'kokoro' },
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
    providerPost.mockReset().mockImplementation(async () => audioReply(tone(2)));
    const { wav, usage } = await voiceChapter(lively, own);

    expect(usage).toEqual({ tokensIn: 0, tokensOut: 0 });
    expect(readWav(wav).pcm.equals(Buffer.concat([tone(2), silence(0.3, RATE), tone(2)]))).toBe(
      true
    );
    expect(providerPost.mock.calls.map(([url]) => url)).toEqual(
      Array(2).fill('http://localhost:8880/v1/audio/speech')
    );
    expect(providerPost.mock.calls.map(([, request]) => JSON.parse(request.body))).toEqual([
      {
        model: 'kokoro',
        voice: 'af_heart',
        input: 'See archive twenty-six twelve, dot, two seven seven three zero.',
        response_format: 'pcm',
      },
      { model: 'kokoro', voice: 'am_michael', input: 'Why?', response_format: 'pcm' },
    ]);
    expect(providerPost.mock.calls[0][1].headers).not.toHaveProperty('Authorization');
  });

  it('accepts a short line that was spoken quickly', async () => {
    providerPost.mockImplementation(async () => audioReply(tone(1.49)));
    const quick = { ...chapter, turns: [{ speaker: 'A', text: 'So how do we get out of it?' }] };
    const { wav } = await voiceChapter(quick, own);
    expect(readWav(wav).pcm.length).toBe(tone(1.49).length);
  });

  it('sends the key when there is one', async () => {
    providerPost.mockReset().mockImplementation(async () => audioReply(tone(2)));
    await voiceChapter(chapter, { ...own, service: { ...own.service, apiKey: 'secret' } });
    expect(providerPost.mock.calls[0][1].headers.Authorization).toBe('Bearer secret');
  });

  it.each([
    ['a WAV file', () => audioReply(buildWav(tone(2), RATE), 'audio/wav')],
    ['no type', () => audioReply(tone(2), '')],
    ['a stray last byte', () => audioReply(Buffer.concat([tone(2), Buffer.alloc(1)]))],
  ])('reads %s', async (_, reply) => {
    providerPost.mockImplementation(async () => reply());
    const { wav } = await voiceChapter(chapter, own);
    expect(readWav(wav).pcm.length).toBe(tone(2).length * 2 + silence(0.3, RATE).length);
  });

  it('keeps the rate named in the type, and refuses two rates in one chapter', async () => {
    const at16k = () => audioReply(tone(2), 'audio/pcm; rate=16000');
    providerPost.mockImplementation(async () => at16k());
    const { wav } = await voiceChapter(chapter, own);
    expect(readWav(wav).sampleRate).toBe(16000);

    const replies = [at16k(), audioReply(tone(2))];
    providerPost.mockImplementation(async () => replies.shift());
    await expect(voiceChapter(chapter, own)).rejects.toThrow(/different sample rates/);
  });

  it.each([
    ['named', () => audioReply('mp3 data', 'audio/mpeg'), /audio\/mpeg/],
    ['behind a loose label', () => audioReply('ID3', 'application/octet-stream'), /compressed/],
  ])('refuses a compressed format %s, and does not ask twice', async (_, reply, message) => {
    providerPost.mockImplementation(async () => reply());
    await expect(voiceChapter(chapter, own)).rejects.toMatchObject({
      status: 400,
      code: null,
      message: expect.stringMatching(message),
    });
  });

  it.each([
    ['nothing', () => audioReply(''), /no audio/],
    ['a stray byte', () => audioReply('x'), /part of it is missing/],
    ['a turn cut short', () => audioReply(tone(0.1)), /part of it is missing/],
    ['an error', () => new Response('no such voice', { status: 400 }), /speech-service.*400/],
    [
      'silence on the line',
      () => {
        throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' });
      },
      /speech-service: connection failed \(ECONNREFUSED\)/,
    ],
  ])('explains %s', async (_, reply, message) => {
    providerPost.mockImplementation(async () => reply());
    await expect(voiceChapter(chapter, own)).rejects.toThrow(message);
  });
});

it('a part is identified by its words, the voices, and the service, never by the key', () => {
  const keyOf = (c, sound) => chapterParts(c, sound)[0].key;
  const key = keyOf(chapter, options);
  expect(keyOf(structuredClone(chapter), options)).toBe(key);
  const changed = [
    keyOf({ ...chapter, turns: chapter.turns.slice(0, 1) }, options),
    keyOf(chapter, { ...options, voices: { A: 'Charon', B: 'Kore' } }),
    keyOf(chapter, { ...options, service: { ...service, model: 'gemini-3.8-flash-lite-tts' } }),
    keyOf(chapter, { ...options, service: { ...service, baseUrl: 'http://x' } }),
  ];
  expect(new Set([key, ...changed]).size).toBe(5);
  expect(keyOf(chapter, { ...options, service: { ...service, apiKey: 'new' } })).toBe(key);
});

describe('episode cost', () => {
  afterEach(() => vi.useRealTimers());

  it('prices the voices at 25 tokens a second, before and after the January change', () => {
    const saved = {
      textModel: DEFAULT_MODEL_ID,
      textUsage: [{ tokensIn: 0, tokensOut: 0 }],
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
    expect(episodeCost({ textModel: DEFAULT_MODEL_ID, textUsage: undefined })).toBeNull();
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
        textUsage: [{ cacheCreateTok: 4e6 }, { cacheReadTok: 1e7 }],
        speechModel: 'gemini-3.8-flash-tts',
        speechUsage: { tokensIn: 0, tokensOut: 0 },
      });
    const { inputPerMTok, cachedInputPerMTok } = MODEL_REGISTRY['claude-sonnet-5.6'];
    expect(cost('claude-sonnet-5.6')).toBeCloseTo(5 * inputPerMTok + 10 * cachedInputPerMTok);
    expect(cost(DEFAULT_MODEL_ID)).toBe(0);
  });
});
