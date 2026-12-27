import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { callModelMock, actualCallModel, providerPostMock } = vi.hoisted(() => ({
  callModelMock: vi.fn(),
  actualCallModel: { fn: null },
  providerPostMock: vi.fn(),
}));

vi.mock('../../lib/llm/providerPost.js', () => ({
  providerPost: providerPostMock,
}));

vi.mock('../../lib/llm/callModel.js', async (importOriginal) => {
  const actual = await importOriginal();
  actualCallModel.fn = actual.callModel;
  callModelMock.mockImplementation((...args) => actual.callModel(...args));
  return { ...actual, callModel: callModelMock };
});

import { buildBundleFiles } from '../../lib/notebooklm/buildBundleFiles.js';
import { getNotebookCredentials } from '../../lib/notebooklm/googleCredentials.js';
import { parseGoogleResponse } from '../../lib/llm/structured/google.js';
import { validateProviderSetup } from '../../lib/llm/validateSetup.js';
import { episodeCost } from '../../lib/podcast/cost.js';
import { findUnspeakable } from '../../lib/podcast/script.js';
import { buildWav, pcmFromAudioPart, readWav } from '../../lib/podcast/wav.js';
import { getModel } from '../../utils/models.js';
import dailyHandler from '../../pages/api/daily.js';
import episodesHandler from '../../pages/api/episodes/[id].js';
import generateHandler from '../../pages/api/generate-notebooklm.js';
import memoryHandler from '../../pages/api/memory.js';
import speechHandler from '../../pages/api/podcast-speech.js';
import sendToNotebookHandler from '../../pages/api/send-to-notebook.js';

function mockRes() {
  const emitter = new EventEmitter();
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    writableEnded: false,
    on: emitter.on.bind(emitter),
    off: emitter.off.bind(emitter),
    emit: emitter.emit.bind(emitter),
    listenerCount: emitter.listenerCount.bind(emitter),
  };
  res.setHeader = (k, v) => {
    res.headers[k] = v;
  };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    res.body = body;
    res.writableEnded = true;
    return res;
  };
  res.send = (body) => {
    res.body = body;
    res.writableEnded = true;
    return res;
  };
  return res;
}

const tempDirs = [];
function makeAdcFile(payload) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adc-test-'));
  tempDirs.push(dir);
  const file = path.join(dir, 'adc.json');
  fs.writeFileSync(file, JSON.stringify(payload));
  return file;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  callModelMock.mockReset();
  callModelMock.mockImplementation((...args) => actualCallModel.fn(...args));
  providerPostMock.mockReset();
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('API validation, aborts, and defensive guards', () => {
  it('rejects non-string and blank-suffix model IDs in getModel', () => {
    expect(getModel(null)).toBeUndefined();
    expect(getModel(123)).toBeUndefined();
    expect(getModel('openrouter/')).toBeUndefined();
    expect(getModel('openrouter/   ')).toBeUndefined();
    expect(getModel('own-server/  ')).toBeUndefined();
  });

  it('rejects header-injection and impossible calendar dates on both NotebookLM routes', async () => {
    vi.stubEnv('ACCESS_PASSWORD', 'pw');
    const badDates = ['2026-12-24"\r\nX-Evil: 1', '2026-99-99', '2026-02-31', '2026-00-00'];
    for (const date of badDates) {
      for (const handler of [generateHandler, sendToNotebookHandler]) {
        const res = mockRes();
        await handler(
          {
            method: 'POST',
            body: {
              password: 'pw',
              briefing: { papers: [] },
              papers: [{ arxivId: '2612.00001' }],
              notebookLMModel: 'gemini-helium',
              date,
            },
          },
          res
        );
        expect(res.statusCode).toBe(400);
        expect(res.body.error).toMatch(/date must be YYYY-MM-DD/i);
      }
    }
    expect(callModelMock).not.toHaveBeenCalled();

    // Both routes treat date: null identically (falling back to today).
    for (const handler of [generateHandler, sendToNotebookHandler]) {
      const res = mockRes();
      await handler(
        {
          method: 'POST',
          body: {
            password: 'pw',
            briefing: { papers: [] },
            papers: [{ arxivId: '2612.00001' }],
            notebookLMModel: 'no-such-model',
            date: null,
          },
        },
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toMatch(/unknown/i);
    }
  });

  it('aborts buildBundleFiles after step 1 before calling step 2 and rethrows step 2 aborts', async () => {
    const controller = new AbortController();
    callModelMock.mockImplementationOnce(async () => {
      controller.abort(new Error('client gone'));
      return { text: '# Plan\n\nPaper 2612.00001' };
    });
    const baseInput = {
      briefing: { papers: [{ arxivId: '2612.00001', title: 'T' }] },
      papers: [{ arxivId: '2612.00001', title: 'T', readStatus: 'full' }],
      podcastDuration: 'short',
      podcastNotes: [],
      date: '2026-12-24',
      provider: 'google',
      model: 'gemini-helium',
      callMode: { mode: 'live' },
    };
    await expect(buildBundleFiles({ ...baseInput, signal: controller.signal })).rejects.toThrow(
      'client gone'
    );
    expect(callModelMock).toHaveBeenCalledTimes(1);

    const controller2 = new AbortController();
    callModelMock.mockReset();
    callModelMock
      .mockResolvedValueOnce({ text: '# Plan\n\nPaper 2612.00001' })
      .mockImplementationOnce(async () => {
        controller2.abort(new Error('step 2 gone'));
        throw new Error('step 2 gone');
      });
    await expect(buildBundleFiles({ ...baseInput, signal: controller2.signal })).rejects.toThrow(
      'step 2 gone'
    );
    expect(callModelMock).toHaveBeenCalledTimes(2);
  });

  it('stops quietly and detaches close listeners when the client disconnects on send-to-notebook', async () => {
    vi.stubEnv('ACCESS_PASSWORD', 'pw');
    vi.stubEnv('GOOGLE_AI_API_KEY', 'key');
    const file = makeAdcFile({
      type: 'authorized_user',
      quota_project_id: 'proj',
      client_id: 'id',
      client_secret: 'secret',
      refresh_token: 'tok',
    });
    vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', file);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = mockRes();
    let fetchCalled = false;
    vi.stubGlobal('fetch', async (_url, init) => {
      fetchCalled = true;
      res.emit('close');
      expect(init.signal.aborted).toBe(true);
      throw new DOMException('aborted', 'AbortError');
    });
    await sendToNotebookHandler(
      {
        method: 'POST',
        body: {
          password: 'pw',
          briefing: { papers: [] },
          papers: [{ arxivId: '2612.00001' }],
          notebookLMModel: 'gemini-helium',
          date: '2026-12-24',
        },
      },
      res
    );
    expect(fetchCalled).toBe(true);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(res.writableEnded).toBe(false);
    expect(res.listenerCount('close')).toBe(0);
  });

  it('rejects null and incomplete Google credential files', async () => {
    vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', makeAdcFile(null));
    await expect(getNotebookCredentials()).rejects.toThrow(/not a JSON object/i);

    vi.stubEnv(
      'GOOGLE_APPLICATION_CREDENTIALS',
      makeAdcFile({ type: 'authorized_user', quota_project_id: 'proj', refresh_token: 'tok' })
    );
    await expect(getNotebookCredentials()).rejects.toThrow(/missing required fields/i);
  });

  it('validates WAV/PCM sample rates, alignment, and fmt chunk bounds', () => {
    const sample = Buffer.alloc(4).toString('base64');
    expect(() => pcmFromAudioPart({ data: sample, mimeType: 'audio/pcm;rate=0' })).toThrow(
      /sample rate/
    );
    expect(() => pcmFromAudioPart({ data: sample, mimeType: 'audio/pcm;rate=192001' })).toThrow(
      /sample rate/
    );
    expect(() => pcmFromAudioPart({ data: sample, mimeType: 'audio/pcm;rate=-1' })).toThrow(
      /sample rate/
    );
    expect(() => pcmFromAudioPart({ data: sample, mimeType: 'audio/pcm;rate=16000.5' })).toThrow(
      /sample rate/
    );
    expect(() =>
      pcmFromAudioPart({
        data: Buffer.alloc(3).toString('base64'),
        mimeType: 'audio/pcm;rate=16000',
      })
    ).toThrow(/16-bit samples/);

    const valid = buildWav(Buffer.alloc(4), 24000);
    const badRate = Buffer.from(valid);
    badRate.writeUInt32LE(200000, 24);
    expect(() => readWav(badRate)).toThrow(/WAV format/);

    const badFmtSize = Buffer.from(valid);
    badFmtSize.writeUInt32LE(18, 16);
    expect(() => readWav(badFmtSize.subarray(0, 36))).toThrow(/fmt chunk/);
  });

  it('handles non-object JSON in callModel and trims apiKey in validateProviderSetup', async () => {
    providerPostMock.mockResolvedValueOnce(
      new Response('null', { status: 200, headers: { 'content-type': 'application/json' } })
    );
    let caught;
    try {
      await actualCallModel.fn(
        { provider: 'google', model: 'gemini-2.5-flash', prompt: 'hi', apiKey: 'k' },
        { mode: 'live' }
      );
    } catch (err) {
      caught = err;
    }
    expect(providerPostMock).toHaveBeenCalledTimes(1);
    expect(caught).toBeInstanceOf(TypeError);
    expect(caught.usage).toBeUndefined();

    let seenKey = null;
    await validateProviderSetup({
      provider: 'anthropic',
      model: 'claude-sonnet-4-6',
      apiKey: '  sk-test  ',
      fetchImpl: async (_url, init) => {
        seenKey = init.headers['x-api-key'];
        return new Response('{}', { status: 200 });
      },
    });
    expect(seenKey).toBe('sk-test');
  });

  it('returns 400 on malformed payloads in speech, episodes, memory, and daily routes', async () => {
    vi.stubEnv('ACCESS_PASSWORD', 'pw');
    const cases = [
      [
        speechHandler,
        { method: 'POST', body: { password: 'pw', episodeId: '2026-12-24', chapter: -1 } },
      ],
      [
        speechHandler,
        {
          method: 'POST',
          body: { password: 'pw', episodeId: '2026-12-24', chapter: 0, voices: [] },
        },
      ],
      [
        speechHandler,
        {
          method: 'POST',
          body: {
            password: 'pw',
            episodeId: '2026-12-24',
            chapter: 0,
            voices: { A: 123, B: 'Kore' },
          },
        },
      ],
      [
        episodesHandler,
        { method: 'PUT', query: { id: '2026-12-24' }, body: { password: 'pw', prepared: null } },
      ],
      [
        episodesHandler,
        {
          method: 'PUT',
          query: { id: '2026-12-24' },
          body: { password: 'pw', prepared: { script: { chapters: 'nope' } } },
        },
      ],
      [
        memoryHandler,
        { method: 'POST', body: { password: 'pw', action: 'settings', models: null } },
      ],
      [
        memoryHandler,
        { method: 'POST', body: { password: 'pw', action: 'settings', models: { reading: 123 } } },
      ],
      [
        dailyHandler,
        {
          method: 'POST',
          body: { password: 'pw', action: 'start', command: 'brief', limit: 5, read: [123] },
        },
      ],
      [dailyHandler, { method: 'POST', body: { password: 'pw', action: 'read', ids: 'bad' } }],
    ];
    for (const [handler, req] of cases) {
      const res = mockRes();
      await handler(req, res);
      expect(res.statusCode).toBe(400);
    }
  });

  it('filters thought parts in Google responses, guards speechUsage, and checks arXiv ID units/versions', () => {
    const parsed = parseGoogleResponse({
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            parts: [{ thought: true, text: 'secret reasoning' }, { text: 'final answer' }],
          },
        },
      ],
      usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 2 },
    });
    expect(parsed.text).toBe('final answer');
    expect(episodeCost({ textUsage: [], textModel: 'gemini-helium' })).toBeNull();
    expect(
      episodeCost({ textUsage: [], textModel: 'gemini-helium', speechUsage: 'bad' })
    ).toBeNull();
    expect(findUnspeakable('at 1412.4058 MHz')).toBeNull();
    expect(findUnspeakable('at 5\tÅ')?.found).toBe('Å');
    expect(findUnspeakable('paper 2612.27730v2 MHz')?.found).toBe('2612.27730v2');
    expect(findUnspeakable('paper 2612.27730 says')?.what).toBe('an arXiv ID outside [[ ]]');
  });
});
