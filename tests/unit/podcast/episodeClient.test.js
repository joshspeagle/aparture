import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { heldReason, prepareEpisode, voiceEpisode } from '../../../lib/podcast/episodeClient.js';
import { STAGE_MODELS } from '../../../utils/models.js';

const scriptOf = (title, { words = 800, text = 'Why?' } = {}) => ({
  title,
  chapters: [
    {
      title: 'One',
      paperIds: ['2612.00001'],
      turns: [
        { speaker: 'A', text: `This is the paper [[2612.00001]].${' word'.repeat(words - 10)}` },
        { speaker: 'B', text },
      ],
    },
  ],
});
const good = scriptOf('Good');
const edited = scriptOf('Edited');
const unspeakable = scriptOf('Unspeakable', { text: 'Is σ lower?' });
const short = scriptOf('Short', { words: 20 });
const failure = { status: 400 }; // one that is not asked for again
const outage = { status: 500 };

let steps;
let statuses;

// Answers the script requests one after another.
function serve(...replies) {
  vi.stubGlobal('fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    if (url === '/api/check-briefing') {
      return Response.json({ verdict: 'NO', flaggedClaims: [], usage: [{ tokensIn: 5 }] });
    }
    if (url !== '/api/podcast-script') return Response.json({ ok: true });
    steps.push(body);
    const usage = [{ tokensIn: 10 }];
    if (body.step === 'plan') return Response.json({ plan: 'THE PLAN', usage });
    const reply = replies.shift();
    if (reply === failure || reply === outage) {
      return Response.json({ error: 'overloaded', usage }, reply);
    }
    return Response.json({ script: { notes: 'A list.', ...reply }, usage });
  });
}
const prepare = () =>
  prepareEpisode({
    episodeId: 'briefing-1',
    briefing: {},
    papers: [{ arxivId: '2612.00001', title: 'One', abstract: 'x' }],
    length: 'short',
    profile: 'I study priors.',
    model: STAGE_MODELS.Google.writing,
    date: '2026-12-25',
    password: 'pw',
    onStatus: (status) => statuses.push(status),
  });

beforeEach(() => {
  steps = [];
  statuses = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('prepareEpisode', () => {
  it('plans, writes, and edits, and hands each step the one before', async () => {
    serve(good, edited);
    const prepared = await prepare();
    const { script, lengthNote, textUsage } = prepared;
    expect(heldReason(prepared)).toBeNull();
    expect(script).toEqual(edited);
    expect(lengthNote).toBeNull();
    expect(textUsage.map((call) => call.tokensIn)).toEqual([10, 10, 10, 5]);
    expect(steps.map((s) => s.step)).toEqual(['plan', 'script', 'edit']);
    for (const step of steps) expect(step.profile).toBe('I study priors.');
    expect(steps[1].plan).toBe('THE PLAN');
    expect(steps[2].draft).toMatchObject({ title: 'Good' });
    expect(steps[2].problems).toEqual([]);
    expect(statuses).toEqual([
      'Planning the episode…',
      'Writing the script…',
      'Editing the script…',
      'Checking the script against the papers…',
    ]);
  });

  it('has the first edit fix what a voice cannot read in the draft', async () => {
    serve(unspeakable, edited);
    expect((await prepare()).script.title).toBe('Edited');
    expect(steps).toHaveLength(3);
    expect(steps[2].problems).toEqual([expect.stringContaining('a symbol')]);
  });

  it('edits a second time only when the edit has a problem', async () => {
    serve(good, short, edited);
    expect((await prepare()).script.title).toBe('Edited');
    expect(steps[3].draft.title).toBe('Short');
    expect(steps[3].draft.notes).toBeUndefined();
    expect(steps[3].problems).toEqual([expect.stringContaining('outside the 750 to 1200')]);
  });

  it.each([
    ['both edits break it', [good, unspeakable, unspeakable], 'Good', false],
    ['the edit fails', [good, failure], 'Good', false],
    ['the second edit fails', [unspeakable, short, failure], 'Short', true],
    ['both edits have the wrong length', [good, short, short], 'Good', false],
    [
      'every version has the wrong length',
      [short, short, scriptOf('Last', { words: 20 })],
      'Last',
      true,
    ],
  ])('keeps the best version when %s', async (_, replies, title, noted) => {
    serve(...replies);
    const { script, lengthNote } = await prepare();
    expect(script.title).toBe(title);
    expect(Boolean(lengthNote)).toBe(noted);
  });

  it('asks again after a failure that can pass', async () => {
    vi.useFakeTimers();
    try {
      serve(outage, good, edited);
      const preparing = prepare();
      await vi.runAllTimersAsync();
      const { script, textUsage } = await preparing;
      expect(script.title).toBe('Edited');
      expect(textUsage).toHaveLength(5); // the failed call was billed too
      expect(steps.map((s) => s.step)).toEqual(['plan', 'script', 'script', 'edit']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('saves a paid script again when the first save fails', async () => {
    vi.useFakeTimers();
    try {
      serve(good, edited);
      const answer = globalThis.fetch;
      const saves = [];
      vi.stubGlobal('fetch', async (url, init) => {
        if (init.method === 'PUT' && saves.push(url) === 1) {
          return Response.json({ error: 'the disk is busy' }, { status: 500 });
        }
        return answer(url, init);
      });
      const preparing = prepare();
      await vi.runAllTimersAsync();
      expect((await preparing).script).toEqual(edited);
      expect(saves).toHaveLength(2);
      expect(steps).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds a script whose edit failed until the reader has seen it', async () => {
    serve(good, failure);
    const prepared = await prepare();
    expect(prepared.editError).toContain('overloaded');
    expect(heldReason(prepared)).toContain('could not be edited');
  });

  describe('when the claims check does not run', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    async function prepareWith(...checks) {
      serve(good, edited);
      const answer = globalThis.fetch;
      const asked = [];
      vi.stubGlobal('fetch', async (url, init) => {
        if (url !== '/api/check-briefing') return answer(url, init);
        asked.push(JSON.parse(init.body));
        return checks.shift()();
      });
      const preparing = prepare();
      await vi.runAllTimersAsync();
      return { prepared: await preparing, asked };
    }
    const crash = async () => new Response('<html>', { status: 500 });
    const noJson = async () => new Response('not json');
    const offline = async () => {
      throw new Error('connection refused');
    };

    it.each([
      ['the route answers without JSON', crash, 'HTTP 500: google request failed (500)'],
      ['an OK reply is not JSON', noJson, 'network error: '],
      ['the server is out of reach', offline, 'network error: connection refused'],
    ])('asks once more, and keeps the script with the reason when %s', async (_, check, reason) => {
      const { prepared, asked } = await prepareWith(check, check);
      expect(asked).toHaveLength(2);
      expect(prepared.script).toEqual(edited);
      expect(prepared.check).toBeNull();
      expect(prepared.checkError).toContain(reason);
      expect(heldReason(prepared)).toContain('could not be checked');
    });

    it('does not mind one failure, and sends the papers as the writer had them', async () => {
      const flagged = { verdict: 'YES', justification: 'j', flaggedClaims: [{ excerpt: 'x' }] };
      const { prepared, asked } = await prepareWith(crash, async () => Response.json(flagged));
      expect(prepared.check).toEqual(flagged);
      expect(prepared.checkError).toBeNull();
      expect(heldReason(prepared)).toContain('the papers do not support');
      expect(asked[1].papers).toEqual(steps[1].papers);
    });
  });

  it('stops when no version can be voiced', async () => {
    serve(unspeakable, unspeakable, unspeakable);
    await expect(prepare()).rejects.toThrow(/failed its checks.*a symbol/);
    serve(unspeakable, failure);
    await expect(prepare()).rejects.toThrow('overloaded');
  });
});

describe('voiceEpisode', () => {
  it('asks for the same chapter until it is done, with retries for each line', async () => {
    vi.useFakeTimers();
    try {
      const line = { episode: null, more: true };
      const limited = [{ error: 'slow down', retryAfterMs: 1000 }, { status: 429 }];
      const replies = [[line], limited, limited, [line], limited, limited, [{ episode: null }]];
      const asked = [];
      vi.stubGlobal('fetch', async (_url, init) => {
        asked.push(JSON.parse(init.body).chapter);
        return Response.json(...(replies.shift() ?? [{ episode: {} }]));
      });
      const voicing = voiceEpisode({
        episodeId: 'briefing-1',
        prepared: { script: { chapters: [{}, {}] }, savedAt: 'now' },
        speechModel: 'own-service',
        onStatus: (status) => statuses.push(status),
      });
      await vi.runAllTimersAsync();
      await voicing;
      expect(asked).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
      expect(statuses).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
