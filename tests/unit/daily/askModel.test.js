import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chooseModels, openModels } from '../../../lib/daily/askModel.js';
import { STAGE_MODELS } from '../../../utils/models.js';
import { startProviderServer } from '../../helpers/providerServer.js';

let dir;
let stop;
let reply;
let sent;
const usageFile = () => path.join(dir, 'run', 'usage.json');
const request = {
  model: 'gemini-helium',
  prompt: 'Grade these.',
  name: 'grades',
  schema: { type: 'object', properties: {} },
};

// Gemini Helium costs $1.50 and $7.50 per million tokens.
const googleReply = (tokensOut) => ({
  candidates: [{ content: { parts: [{ text: '{"ok":true}' }] }, finishReason: 'STOP' }],
  usageMetadata: { promptTokenCount: 0, candidatesTokenCount: tokensOut },
});

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-model-'));
  vi.stubEnv('GOOGLE_AI_API_KEY', 'test-key');
  sent = 0;
  reply = () => [200, googleReply(100_000)];
  stop = await startProviderServer((_req, res) => {
    sent += 1;
    const [status, body] = reply();
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('openModels', () => {
  it('counts what every call cost, also in an earlier command of the run', async () => {
    const first = await openModels({ usageFile: usageFile(), limit: 5 });
    expect(await first.ask(request)).toEqual({ ok: true });
    expect(first.spent()).toBeCloseTo(0.75);
    const second = await openModels({ usageFile: usageFile(), limit: 5 });
    expect(second.spent()).toBeCloseTo(0.75);
    expect(fs.readFileSync(usageFile(), 'utf8')).not.toContain('test-key');
  });

  it('sends no call that could pass the limit', async () => {
    const { ask } = await openModels({ usageFile: usageFile(), limit: 0.8 });
    await ask(request);
    await expect(ask(request)).rejects.toThrow('limit of $0.80 for this run ($0.75 spent)');
    expect(sent).toBe(1);
  });

  it('counts calls that are still open toward the limit', async () => {
    const { ask } = await openModels({ usageFile: usageFile(), limit: 0.1 });
    const results = await Promise.allSettled([ask(request), ask(request)]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('counts a billed reply that could not be used', async () => {
    const cut = googleReply(10_000);
    cut.candidates[0].finishReason = 'MAX_TOKENS';
    reply = () => [200, cut];
    const { ask, spent } = await openModels({ usageFile: usageFile(), limit: 5 });
    await expect(ask(request)).rejects.toMatchObject({ code: 'OUTPUT_TRUNCATED' });
    expect(spent()).toBeCloseTo(0.075);
  });

  it('does not pay again for a reply whose cost could not be saved', async () => {
    fs.mkdirSync(usageFile(), { recursive: true });
    const { ask } = await openModels({
      usageFile: path.join(usageFile(), 'x', 'usage.json'),
      limit: 5,
    });
    fs.writeFileSync(path.join(usageFile(), 'x'), 'in the way');
    await expect(ask(request)).rejects.toThrow();
    expect(sent).toBe(1);
  });

  it('returns the text of a reply when there is no schema', async () => {
    const { ask } = await openModels({ usageFile: usageFile(), limit: 5 });
    expect(await ask({ ...request, schema: undefined })).toBe('{"ok":true}');
  });

  it('says how many calls the limit pays for beside the ones that are held back', async () => {
    const { ask, callsLeft } = await openModels({ usageFile: usageFile(), limit: 1 });
    await ask(request); // $0.75
    const [small, large] = [10_000, 20_000].map((replyTokens) => ({ ...request, replyTokens }));
    expect(callsLeft([small, small, small, small])).toBe(3);
    expect(callsLeft([small, small], [large])).toBe(1);
    expect(callsLeft([small], [large, large])).toBe(0);
    expect(callsLeft([])).toBe(0);
  });

  it('does not repeat a call with a refused key', async () => {
    reply = () => [401, { error: { message: 'bad key' } }];
    const { ask } = await openModels({ usageFile: usageFile(), limit: 5 });
    await expect(ask(request)).rejects.toThrow('bad key');
    expect(sent).toBe(1);
  });
});

describe('chooseModels', () => {
  it('takes the defaults of a provider with a key', () => {
    expect(chooseModels(null)).toEqual({
      grading: STAGE_MODELS.Google.scoringModel,
      ranking: STAGE_MODELS.Google.briefingModel,
      reading: STAGE_MODELS.Google.pdfModel,
      writing: STAGE_MODELS.Google.briefingModel,
      checking: STAGE_MODELS.Google.scoringModel,
    });
  });

  it('takes the models that the settings name, if they can be called', () => {
    vi.stubEnv('CLAUDE_API_KEY', 'test-key');
    const { filterModel } = STAGE_MODELS.Anthropic;
    expect(chooseModels({ grading: filterModel }).grading).toBe(filterModel);
    expect(() => chooseModels({ ranking: 'no-such-model' })).toThrow('unknown ranking model');
    expect(() => chooseModels({ ranking: STAGE_MODELS.xAI.pdfModel })).toThrow('XAI_API_KEY');
  });

  it('asks for no model that the command does not use', () => {
    const named = { grading: STAGE_MODELS.Google.pdfModel, writing: 'unknown' };
    expect(chooseModels(named, ['grading'])).toEqual({ grading: named.grading });
    expect(() => chooseModels(named)).toThrow('unknown writing model');
  });

  it('says so when there is no key', () => {
    vi.stubEnv('GOOGLE_AI_API_KEY', '');
    expect(() => chooseModels()).toThrow('No API key');
  });
});
