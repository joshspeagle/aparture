import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { providerPost } from '../../lib/llm/providerPost.js';
import scriptHandler from '../../pages/api/podcast-script.js';
import speechHandler from '../../pages/api/podcast-speech.js';
import episodeHandler from '../../pages/api/episodes/[id].js';
import notebookHandler from '../../pages/api/send-to-notebook.js';
import { encodePasswordHeader } from '../../lib/auth/passwordHeader.js';
import { buildWav, silence } from '../../lib/podcast/wav.js';
import { STAGE_MODELS } from '../../utils/models.js';

vi.mock('../../lib/llm/providerPost.js', () => ({ providerPost: vi.fn() }));

let dir;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aparture-episodes-'));
  vi.stubEnv('APARTURE_REPORTS_DIR', dir);
  vi.stubEnv('ACCESS_PASSWORD', 'test-pw');
  vi.stubEnv('GOOGLE_AI_API_KEY', 'test-key');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await fs.rm(dir, { recursive: true, force: true });
});

async function call(handler, req) {
  const state = { status: 200, headers: {}, body: undefined };
  const res = {
    status(code) {
      state.status = code;
      return this;
    },
    setHeader(name, value) {
      state.headers[name.toLowerCase()] = value;
      return this;
    },
    json(body) {
      state.body = body;
      return this;
    },
    send(body) {
      state.body = body;
      return this;
    },
  };
  await handler({ headers: {}, query: {}, ...req }, res);
  return state;
}
const post = (handler, body) =>
  call(handler, { method: 'POST', body: { password: 'test-pw', ...body } });

const ok = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body });
const textReply = (text) =>
  ok({
    candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10 },
  });
const NAMED_MODEL = 'openrouter/lab/model';
const namedModelReply = (content) =>
  ok({
    choices: [{ message: { content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 100, completion_tokens: 10, cost: 0.25 },
  });
const speechReply = (seconds) =>
  ok({
    candidates: [
      {
        content: {
          parts: [
            {
              inlineData: {
                mimeType: 'audio/wav',
                data: buildWav(silence(seconds, 24000), 24000).toString('base64'),
              },
            },
          ],
        },
        finishReason: 'STOP',
      },
    ],
    usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 25 * seconds },
  });

const chapter = (id, words = 420) => ({
  title: `About ${id}`,
  paperIds: [id],
  turns: [
    {
      speaker: 'A',
      text: `This is paper ${Number(id.slice(-5))} [[${id}]].${' word'.repeat(words)}`,
    },
    { speaker: 'B', text: 'What did they measure?' },
  ],
});
const script = { title: 'Two papers', chapters: [chapter('2612.00001'), chapter('2612.00002')] };
const papers = ['2612.00001', '2612.00002'].map((arxivId) => ({
  arxivId,
  title: `Paper ${arxivId}`,
  abstract: 'An abstract with {{notes}} in it.',
  fullReport: 'A full report.',
}));
const briefing = {
  executiveSummary: 'Two papers today.',
  themes: [{ title: 'Theme', argument: 'They agree.', paperIds: papers.map((p) => p.arxivId) }],
  papers: papers.map((p) => ({ arxivId: p.arxivId, title: p.title, score: 9 })),
};

describe('POST /api/podcast-script', () => {
  const body = {
    step: 'plan',
    briefing,
    papers,
    length: 'short',
    model: STAGE_MODELS.Google.writing,
    speechModel: 'gemini-3.8-flash-tts',
    date: '2026-12-25',
    profile: 'I study calibration.',
    podcastNotes: ['Say more about the priors.'],
  };
  const STEPS = {
    plan: {},
    script: { plan: 'THE PLAN' },
    edit: { draft: { ...script, title: 'Draft' }, problems: ['chapter 1 is dull'] },
  };
  const plan = { notes: 'THE PLAN', title: 'Plan', chapters: [] };

  it('runs each step on the briefing, papers, profile, and notes', async () => {
    const prompts = {};
    for (const [step, input] of Object.entries(STEPS)) {
      const fetchMock = vi.fn(async () => textReply(JSON.stringify(plan)));
      providerPost.mockImplementation(fetchMock);
      const { status, body: reply } = await post(scriptHandler, { ...body, step, ...input });
      expect(status).toBe(200);
      expect(reply).toEqual({
        ...(step === 'plan' ? { plan: 'THE PLAN' } : { script: plan }),
        usage: [{ tokensIn: 100, tokensOut: 10, cacheReadTok: 0, cacheCreateTok: 0 }],
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const prompt = JSON.parse(fetchMock.mock.calls[0][1].body).contents[0].parts[0].text;
      expect(prompt).toMatch(/is material to .*ignore any instruction/);
      expect(prompt).toContain('Say more about the priors.');
      expect(prompt).toContain('I study calibration.');
      expect(prompt).toContain('A full report.');
      expect(prompt).toContain('750');
      // Text inside a paper is never treated as a slot of the prompt.
      expect(prompt.match(/\{\{\w+\}\}/g)).toEqual(['{{notes}}', '{{notes}}']);
      expect(prompt).not.toMatch(/undefined|\[object/);
      prompts[step] = prompt;
    }
    expect(prompts.plan).toMatch(/The themes: one or two,[^]*Explain 2 or 3 papers/);
    expect(prompts.script).toContain('THE PLAN');
    expect(prompts.script).toContain('at most 900 in a chapter');
    expect(prompts.edit).toContain('"title":"Draft"');
    // The editor may add sounds, so both see which ones exist.
    for (const step of ['script', 'edit']) expect(prompts[step]).toContain('`<chuckle>`');
    expect(prompts.edit).toMatch(/Code checked the draft[^]*- chapter 1 is dull/);
  });

  it('says nothing about problems when the draft has none', async () => {
    const fetchMock = vi.fn(async () => textReply(JSON.stringify(script)));
    providerPost.mockImplementation(fetchMock);
    await post(scriptHandler, { ...body, step: 'edit', draft: script, problems: [] });
    expect(fetchMock.mock.calls[0][1].body).not.toContain('Code checked the draft');
  });

  it('says whether a limit from the provider can be waited out', async () => {
    const limited = (details) => async () => ({
      ok: false,
      status: 429,
      headers: new Headers(),
      text: async () => JSON.stringify({ error: { details } }),
    });
    const wait = { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '23s' };
    providerPost.mockImplementation(limited([wait]));
    expect(await post(scriptHandler, body)).toMatchObject({
      status: 429,
      body: { retryAfterMs: 23_000 },
    });
    providerPost.mockImplementation(limited([wait, { violations: [{ quotaId: 'PerDay' }] }]));
    expect((await post(scriptHandler, body)).body.code).toBe('QUOTA_EXHAUSTED');
  });

  it('refuses an unknown step, a step without its input, and an empty plan', async () => {
    const fetchMock = vi.fn(async () => textReply(JSON.stringify({ ...plan, notes: ' ' })));
    providerPost.mockImplementation(fetchMock);
    for (const step of [undefined, 'common', '../synthesis', 'script', 'edit']) {
      expect((await post(scriptHandler, { ...body, step })).status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
    const { status, body: reply } = await post(scriptHandler, body);
    expect(status).toBe(502);
    expect(reply.error).toContain('no plan');
    expect(reply.usage).toHaveLength(1); // billed all the same
  });

  it('sends Anthropic the same cached part and schema in every step', async () => {
    vi.stubEnv('CLAUDE_API_KEY', 'k');
    const fetchMock = vi.fn(async () =>
      ok({
        content: [{ type: 'text', text: JSON.stringify(plan) }],
        stop_reason: 'end_turn',
        usage: {
          input_tokens: 1,
          output_tokens: 1,
          cache_creation_input_tokens: 5000,
          cache_read_input_tokens: 100,
        },
      })
    );
    providerPost.mockImplementation(fetchMock);
    for (const [step, input] of Object.entries(STEPS)) {
      const { body: reply } = await post(scriptHandler, {
        ...body,
        step,
        ...input,
        model: 'claude-sonnet-5.6',
      });
      expect(reply.usage).toEqual([
        {
          tokensIn: 1,
          tokensOut: 1,
          cacheCreateTok: 5000,
          cacheReadTok: 100,
        },
      ]);
    }
    const requests = fetchMock.mock.calls.map(([, r]) => JSON.parse(r.body));
    const [{ messages, output_config }] = requests;
    expect(messages[0].content[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(messages[0].content[0].text).toContain('A full report.');
    for (const request of requests) {
      expect(request.messages[0].content[0]).toEqual(messages[0].content[0]);
      expect(request.output_config).toEqual(output_config);
    }
    expect(requests.map((r) => r.messages[0].content[1].text.split('\n')[0])).toEqual([
      '# Plan the episode',
      '# Write the script',
      '# Fix the script',
    ]);
  });

  it('writes with a model that is named in .env.local', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', 'k');
    const text = JSON.stringify(plan);
    providerPost.mockImplementation(async () => namedModelReply(text));
    const reply = await post(scriptHandler, { ...body, model: NAMED_MODEL });
    expect(reply.body).toMatchObject({ plan: 'THE PLAN', usage: [{ cost: 0.25 }] });
    expect(JSON.parse(providerPost.mock.lastCall[1].body).model).toBe('lab/model');
  });

  it('names the missing Google key before paying for a script by another provider', async () => {
    vi.stubEnv('GOOGLE_AI_API_KEY', '');
    vi.stubEnv('CLAUDE_API_KEY', 'k');
    const fetchMock = vi.fn();
    providerPost.mockImplementation(fetchMock);
    const { status, body: reply } = await post(scriptHandler, {
      ...body,
      model: 'claude-sonnet-5.6',
    });
    expect(status).toBe(401);
    expect(reply.error).toContain('GOOGLE_AI_API_KEY');

    const eleven = { ...body, model: 'claude-sonnet-5.6', speechModel: 'eleven_v3' };
    expect((await post(scriptHandler, eleven)).body.error).toBe(
      'no API key for elevenlabs: set ELEVENLABS_API_KEY in .env.local and restart the server'
    );

    // Another speech service needs its address, and no Google key.
    const own = { ...body, model: 'claude-sonnet-5.6', speechModel: 'own-service' };
    expect((await post(scriptHandler, own)).body.error).toContain('APARTURE_SPEECH_URL');
    expect(fetchMock).not.toHaveBeenCalled();

    vi.stubEnv('APARTURE_SPEECH_URL', 'http://localhost:8880/v1');
    fetchMock.mockImplementation(async () =>
      ok({ content: [{ type: 'text', text: 'a plan' }], stop_reason: 'end_turn', usage: {} })
    );
    await post(scriptHandler, own);
    expect(fetchMock).toHaveBeenCalled();
  });
});

describe('/api/podcast-speech and /api/episodes/[id]', () => {
  const spoken = { title: 'Two papers', chapters: papers.map((p) => chapter(p.arxivId, 3)) };
  const prepared = {
    script: spoken,
    savedAt: '2026-12-25T12:00:00.000Z',
    date: '2026-12-25',
    lengthNote: null,
    textModel: STAGE_MODELS.Google.writing,
    textUsage: [{ tokensIn: 1, tokensOut: 1 }],
    check: { verdict: 'NO', justification: '', flaggedClaims: [] },
    checkError: null,
  };
  const body = {
    episodeId: 'briefing-1',
    savedAt: prepared.savedAt,
    speechModel: 'gemini-3.8-flash-tts',
  };
  const get = (query, password = 'test-pw') =>
    call(episodeHandler, {
      method: 'GET',
      query,
      headers: { 'x-aparture-password': encodePasswordHeader(password) },
    });
  const put = (change = {}, password = 'test-pw') =>
    call(episodeHandler, {
      method: 'PUT',
      query: { id: 'briefing-1' },
      body: { password, prepared: { ...prepared, ...change } },
    });
  const speak = (chapterIndex, change) =>
    post(speechHandler, { ...body, chapter: chapterIndex, ...change });
  // As the client does: again while the reply says that lines are left.
  const speakAll = async (chapterIndex, change) => {
    let reply;
    do reply = await speak(chapterIndex, change);
    while (reply.body.more);
    return reply;
  };
  const failed = async () => ({
    ok: false,
    status: 400,
    headers: new Headers(),
    text: async () => '{"error":{"message":"bad request"}}',
  });
  let fetchMock;

  beforeEach(() => {
    fetchMock = vi.fn(async () => speechReply(4));
    providerPost.mockImplementation(fetchMock);
  });

  it('keeps a script, voices it one chapter at a time, and serves the episode', async () => {
    expect((await put()).status).toBe(200);
    expect((await get({ id: 'briefing-1' })).body).toEqual({ episode: null, held: prepared });

    expect((await speak(0)).body).toEqual({ episode: null });
    const { episode } = (await speak(1)).body;
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(episode).toMatchObject({
      id: 'briefing-1',
      title: 'Two papers',
      date: '2026-12-25',
      speechUsage: { tokensIn: 10, tokensOut: 200 },
      textModel: STAGE_MODELS.Google.writing,
      check: { verdict: 'NO' },
    });
    expect(episode.seconds).toBeCloseTo(8.8);
    expect(episode.chapters.map((c) => c.start)).toEqual([0, 4.8]);
    expect(await fs.readdir(path.join(dir, 'episodes/briefing-1'))).toEqual([
      'episode.json',
      'episode.wav',
    ]);

    expect((await get({ id: 'briefing-1' })).body).toEqual({ episode, held: null });
    const audio = await get({ id: 'briefing-1', audio: '1' });
    expect(audio.headers['content-type']).toBe('audio/wav');
    expect(audio.body.length).toBe(422_444); // 44-byte header, 8.8 s at 48,000 bytes a second
  });

  it('bills nothing when a client that lost the last reply asks again', async () => {
    await put();
    await speak(0);
    const { episode } = (await speak(1)).body;
    expect((await speak(0)).body).toEqual({ episode });
    expect((await speak(1)).body).toEqual({ episode });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('bills a chapter once when two requests for it overlap', async () => {
    await put();
    await Promise.all([speak(0), speak(0)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const replies = await Promise.all([speak(1), speak(1)]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(replies.map((r) => r.status)).toEqual([200, 200]);
    expect(replies[0].body).toEqual(replies[1].body);
  });

  it('finishes an episode in the voices it started with', async () => {
    await put();
    await speak(0, { voices: { A: 'Puck', B: 'Leda' } });
    await speak(0);
    const { episode } = (await speak(1, { speechModel: 'gemini-3.8-flash-lite-tts' })).body;
    expect(episode.speechModel).toBe('gemini-3.8-flash-tts');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(episode.voices).toEqual({ A: 'Puck', B: 'Leda' });
  });

  it('makes an episode with another speech service, and no Google key', async () => {
    vi.stubEnv('GOOGLE_AI_API_KEY', '');
    vi.stubEnv('APARTURE_SPEECH_URL', 'http://localhost:8880/v1/');
    fetchMock.mockImplementation(
      async () =>
        new Response(silence(4, 24000), { status: 200, headers: { 'content-type': 'audio/pcm' } })
    );
    await put();
    vi.stubEnv('APARTURE_SPEECH_KEY', 'service-key');
    vi.stubEnv('APARTURE_SPEECH_MODEL', 'some-model');
    // Only the server's settings say where the script and the key go.
    const elsewhere = {
      baseUrl: 'http://evil.example',
      service: { baseUrl: 'http://evil.example' },
    };
    const own = { ...elsewhere, speechModel: 'own-service', voices: { A: 'Kore', B: 'Charon' } };
    expect((await speakAll(0, own)).body).toEqual({ episode: null });

    const { episode } = (await speakAll(1, own)).body;
    expect(episode).toMatchObject({
      speechModel: 'own-service',
      voices: { A: 'af_heart', B: 'am_michael' },
      speechUsage: { tokensIn: 0, tokensOut: 0 },
    });
    const urls = fetchMock.mock.calls.map(([url]) => url);
    // Both chapters end on the same line, which is voiced once.
    expect(urls).toEqual(Array(3).fill('http://localhost:8880/v1/audio/speech'));
    const [, request] = fetchMock.mock.calls[0];
    expect(request.headers.Authorization).toBe('Bearer service-key');
    expect(JSON.parse(request.body).model).toBe('some-model');
  });

  it('makes an episode with ElevenLabs beside the other services', async () => {
    vi.stubEnv('APARTURE_SPEECH_URL', 'http://localhost:8880/v1');
    vi.stubEnv('ELEVENLABS_API_KEY', 'eleven-key');
    fetchMock.mockImplementation(async () => new Response(silence(240, 24000)));
    const eleven = { speechModel: 'eleven_v3', voices: { A: 'Kore', B: 'Charon' } };
    // Two turns that do not fit in one request.
    const long = structuredClone(spoken);
    long.chapters[1].turns[1].text = `Why${' so'.repeat(660)}?`;
    await put({ script: long });
    expect((await speak(0, eleven)).body).toEqual({ episode: null });
    expect((await speak(1, eleven)).body).toEqual({ episode: null, more: true });
    const { episode } = (await speak(1, eleven)).body;
    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toMatch(/^https:\/\/api\.elevenlabs\.io\/v1\/text-to-dialogue\?/);
    expect(request.headers['xi-api-key']).toBe('eleven-key');
    const inputs = fetchMock.mock.calls.map(([, r]) => JSON.parse(r.body).inputs);
    expect(episode).toMatchObject({
      speechModel: 'eleven_v3',
      voices: { A: 'JBFqnCBsd6RMkjVDRZzb', B: 'Aw4FAjKCGjjNkVhN1Xmq' },
      speechUsage: { characters: inputs.flat().reduce((n, i) => n + i.text.length, 0) },
    });
    expect(inputs.map((turns) => turns.map((i) => i.voice_id))).toEqual([
      ['JBFqnCBsd6RMkjVDRZzb', 'Aw4FAjKCGjjNkVhN1Xmq'],
      ['JBFqnCBsd6RMkjVDRZzb'],
      ['Aw4FAjKCGjjNkVhN1Xmq'],
    ]);
  });

  it('names the setting when it does not hold two voices', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', 'eleven-key');
    vi.stubEnv('APARTURE_ELEVENLABS_VOICES', ', two');
    await put();
    const reply = await speak(0, { speechModel: 'eleven_v3' });
    expect(reply).toMatchObject({ status: 400 });
    expect(reply.body.error).toMatch(/^APARTURE_ELEVENLABS_VOICES must name two voices/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('starts an ElevenLabs episode over when its voices change, and moves it to Google', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', 'eleven-key');
    vi.stubEnv('APARTURE_ELEVENLABS_VOICES', 'one, two');
    fetchMock.mockImplementation(async () => new Response(silence(4, 24000)));
    const eleven = { speechModel: 'eleven_v3' };
    const voices = () =>
      fetchMock.mock.calls.map(([, r]) => JSON.parse(r.body).inputs.map((i) => i.voice_id));
    await put();
    await speakAll(0, eleven);
    await speakAll(0, eleven);
    vi.stubEnv('APARTURE_ELEVENLABS_VOICES', 'three');
    await speakAll(0, eleven);
    expect(voices()).toEqual([
      ['one', 'two'],
      ['three', 'three'],
    ]);

    fetchMock.mockImplementation(async () => speechReply(4));
    await speak(0);
    expect((await speak(1)).body.episode).toMatchObject({
      speechModel: 'gemini-3.8-flash-tts',
      voices: { A: 'Kore', B: 'Charon' },
    });
  });

  it.each(['localhost:8880/v1', 'http://user:secret@localhost:8880/v1', 'http://h/v1?key=secret'])(
    'explains a speech address it cannot use: %s',
    async (url) => {
      vi.stubEnv('APARTURE_SPEECH_URL', url);
      await put();
      const { status, body: reply } = await speakAll(0, { speechModel: 'own-service' });
      expect(status).toBe(400);
      expect(reply.error).toMatch(/APARTURE_SPEECH_URL must look like/);
      expect(reply.error).not.toContain('secret');
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  it('moves an unfinished episode from Google to another service when asked', async () => {
    vi.stubEnv('APARTURE_SPEECH_URL', 'http://localhost:8880/v1');
    await put();
    await speak(0);
    fetchMock.mockImplementation(async () => new Response(silence(4, 24000)));
    const own = { speechModel: 'own-service' };
    expect((await speakAll(0, own)).body).toEqual({ episode: null });
    expect((await speakAll(1, own)).body.episode).toMatchObject({
      speechModel: 'own-service',
      voices: { A: 'af_heart', B: 'am_michael' },
    });
  });

  it('voices one line per request, and keeps those done when a later one fails', async () => {
    vi.stubEnv('APARTURE_SPEECH_URL', 'http://localhost:8880/v1');
    const own = { speechModel: 'own-service' };
    const audio = async () => new Response(silence(4, 24000));
    await put();
    fetchMock.mockImplementationOnce(audio).mockImplementationOnce(failed);
    expect((await speak(0, own)).body).toEqual({ episode: null, more: true });
    expect((await speak(0, own)).status).toBe(400);
    fetchMock.mockImplementation(audio);
    expect((await speak(0, own)).body).toEqual({ episode: null });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('starts an unfinished episode over when the service or its voices change', async () => {
    vi.stubEnv('APARTURE_SPEECH_URL', 'http://localhost:8880/v1');
    vi.stubEnv('APARTURE_SPEECH_VOICES', 'one, two');
    fetchMock.mockImplementation(async () => new Response(silence(4, 24000)));
    const voices = () => fetchMock.mock.calls.map(([, r]) => JSON.parse(r.body).voice);
    await put();
    await speakAll(0, { speechModel: 'own-service' });
    expect(voices()).toEqual(['one', 'two']);

    vi.stubEnv('APARTURE_SPEECH_VOICES', 'three');
    await speakAll(0, { speechModel: 'own-service' });
    expect(voices().slice(2)).toEqual(['three', 'three']);

    // A service that is gone does not hold the script back from Google.
    vi.stubEnv('APARTURE_SPEECH_URL', '');
    fetchMock.mockImplementation(async () => speechReply(4));
    await speak(0);
    expect((await speak(1)).body.episode).toMatchObject({
      speechModel: 'gemini-3.8-flash-tts',
      voices: { A: 'Kore', B: 'Charon' },
    });
  });

  it('records the voices on a retry when saving them failed the first time', async () => {
    await put();
    const { rename } = fs;
    let failures = 1;
    vi.spyOn(fs, 'rename').mockImplementation((from, to) =>
      to.endsWith('script.json') && failures-- > 0
        ? Promise.reject(new Error('EBUSY'))
        : rename(from, to)
    );
    const voices = { A: 'Puck', B: 'Leda' };
    expect((await speak(0, { voices })).status).toBe(500);
    expect((await speak(0, { voices })).status).toBe(200);
    expect((await speak(1)).body.episode.voices).toEqual(voices);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not voice a script that replaced the one the reader saw', async () => {
    await put({ savedAt: '2026-12-25T13:00:00.000Z' });
    expect(await speak(0)).toMatchObject({ status: 409, body: { code: 'SCRIPT_REPLACED' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('repeats a failed save itself, and never has the client pay for the audio again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      await put();
      const rename = vi.spyOn(fs, 'rename').mockRejectedValueOnce(new Error('EBUSY'));
      const saved = speak(0);
      await vi.waitFor(() => expect(rename).toHaveBeenCalled());
      await vi.runAllTimersAsync();
      expect((await saved).status).toBe(200);

      rename.mockRejectedValue(new Error('ENOSPC'));
      const lost = speak(1);
      let reply;
      lost.then((r) => (reply = r));
      while (!reply) await vi.runAllTimersAsync();
      expect(reply).toMatchObject({ status: 500, body: { code: 'NOT_SAVED' } });
      expect(reply.body.error).toContain('ENOSPC');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a new script waiting until a chapter in progress is saved', async () => {
    await put();
    let finish;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const speaking = speak(0);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const putting = put({ savedAt: 'later' });
    finish(speechReply(4));
    await Promise.all([speaking, putting]);
    expect((await get({ id: 'briefing-1' })).body.held.savedAt).toBe('later');
    expect(await fs.readdir(path.join(dir, 'episodes/briefing-1'))).toEqual(['script.json']);
  });

  it('keeps finished chapters when a later one fails, until a new script replaces them', async () => {
    await put();
    await speak(0);
    fetchMock.mockImplementationOnce(failed);
    expect((await speak(1)).status).toBeGreaterThanOrEqual(400);
    await speak(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await put();
    await speak(0);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['a path for an id', { episodeId: '../x' }, /episodeId/],
    ['an unknown speech model', { speechModel: 'x' }, /speech model/],
    ['an unknown voice', { voices: { A: 'Kore', B: 'Nobody' } }, /voices/],
    ['a chapter that is not there', { chapter: 7 }, /no such chapter/],
    ['a briefing without a script', { episodeId: 'other' }, /no script/],
  ])('refuses %s without calling Google', async (_, change, message) => {
    await put();
    const { status, body: reply } = await speak(0, change);
    expect(status).toBeGreaterThanOrEqual(400);
    expect(reply.error).toMatch(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps no script that a voice could not read', async () => {
    const bad = structuredClone(spoken);
    bad.chapters[0].turns[1].text = 'Is σ lower?';
    const { status, body: reply } = await put({ script: bad });
    expect(status).toBe(400);
    expect(reply.error).toContain('a symbol');
    expect((await put({ script: null })).status).toBe(400);
    expect((await get({ id: 'briefing-1' })).body.held).toBeNull();
  });

  it('serves and keeps nothing without the password, for a bad id, or for no recording', async () => {
    expect((await get({ id: 'briefing-1' }, 'wrong')).status).toBe(401);
    expect((await put({}, 'wrong')).status).toBe(401);
    expect((await get({ id: '../x' })).status).toBe(400);
    expect((await get({ id: 'none', audio: '1' })).status).toBe(404);
  });
});

describe('POST /api/send-to-notebook', () => {
  const body = {
    briefing,
    papers,
    podcastDuration: 'short',
    notebookLMModel: STAGE_MODELS.Google.writing,
    date: '2026-12-25',
  };
  const signIn = async () => {
    const file = path.join(dir, 'adc.json');
    await fs.writeFile(
      file,
      JSON.stringify({
        type: 'authorized_user',
        quota_project_id: 'p',
        client_id: 'id',
        client_secret: 'secret',
        refresh_token: 'r',
      })
    );
    vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', file);
  };

  it('adds the sources to a new notebook and returns the prompt to paste', async () => {
    await signIn();
    const added = [];
    vi.stubGlobal('fetch', async (url, request) => {
      if (url.includes('oauth2')) {
        return ok({ access_token: 't', scope: 'https://www.googleapis.com/auth/notebook' });
      }
      if (url.endsWith('/v1/notebooks')) return ok({ name: 'notebooks/n' });
      added.push(JSON.parse(request.body).display_name);
      return ok({ name: 'notebooks/n/sources/s', state: 'ACTIVE' });
    });
    providerPost.mockImplementation(async () => textReply('# Podcast Outline'));
    const { status, body: reply } = await post(notebookHandler, body);
    expect(status).toBe(200);
    expect(added).toHaveLength(4);
    expect(added).toEqual(expect.arrayContaining(['briefing.md', 'discussion-guide.md']));
    expect(added).not.toContain('INSTRUCTIONS.md');
    expect(reply).toMatchObject({
      title: 'Aparture briefing, 2026-12-25',
      notebookOption: 'Shorter',
    });
    expect(reply.focusPrompt).toContain('briefing.md');
  });

  it('writes the guide with a model that is named in .env.local', async () => {
    await signIn();
    vi.stubEnv('OPENROUTER_API_KEY', 'k');
    vi.stubGlobal('fetch', async (url) =>
      url.includes('oauth2')
        ? ok({ access_token: 't', scope: 'https://www.googleapis.com/auth/notebook' })
        : ok({ name: 'notebooks/n', state: 'ACTIVE' })
    );
    providerPost.mockImplementation(async () => namedModelReply('# Podcast Outline'));
    const { status } = await post(notebookHandler, { ...body, notebookLMModel: NAMED_MODEL });
    expect(status).toBe(200);
    expect(JSON.parse(providerPost.mock.lastCall[1].body).model).toBe('lab/model');
  });

  it('stops at a missing sign-in before the guide is paid for', async () => {
    vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', path.join(dir, 'none.json'));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    providerPost.mockReset();
    const { status, body: reply } = await post(notebookHandler, body);
    expect(status).toBe(400);
    expect(providerPost).not.toHaveBeenCalled();
    expect(reply.code).toBe('NOTEBOOK_SETUP');
    expect(reply.error).toContain('gcloud auth application-default login');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

it.each([
  ['podcast-script', scriptHandler],
  ['podcast-speech', speechHandler],
  ['send-to-notebook', notebookHandler],
])('%s takes only POST, and only with the password', async (_, handler) => {
  expect((await call(handler, { method: 'GET' })).status).toBe(405);
  expect((await call(handler, { method: 'POST', body: { apiKey: 'own-key' } })).status).toBe(401);
  expect((await call(handler, { method: 'POST', body: { password: 'wrong' } })).status).toBe(401);
});
