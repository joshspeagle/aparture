// Voices one chapter of the script saved for a briefing's episode. The client
// asks for the chapters in order; the request that finds every chapter voiced
// joins them, saves the episode, and returns it. A chapter already on disk is
// never voiced again, and neither is a finished episode.

import { sleep } from '../../lib/analyzer/rateLimit.js';
import { checkAccessPassword } from '../../lib/auth/checkAccessPassword.js';
import { sendProviderErrorResponse } from '../../lib/llm/ProviderError.js';
import { sendRefusalErrorResponse } from '../../lib/llm/RefusalError.js';
import { resolveRouteAuth } from '../../lib/llm/resolveRouteAuth.js';
import {
  episodeDir,
  readEpisode,
  readPartUsage,
  readPartWav,
  readScript,
  saveEpisode,
  savePart,
  saveScript,
  withEpisodeLock,
} from '../../lib/podcast/store.js';
import { chapterKey, joinChapters, voiceChapter } from '../../lib/podcast/voiceChapter.js';
import { DEFAULT_VOICES, SPEECH_MODELS, SPEECH_VOICES } from '../../utils/speechModels.js';

const NOT_SAVED = 'NOT_SAVED';

// A client that asks again after a failed write would pay for the audio again,
// so the write is repeated here. A sync or virus scan can hold a file briefly.
async function keepPaidAudio(save) {
  for (const waitMs of [250, 1000, 4000, null]) {
    try {
      return await save();
    } catch (err) {
      if (waitMs === null) {
        const message = `the audio could not be saved: ${err.message}`;
        throw Object.assign(new Error(message), { code: NOT_SAVED });
      }
      await sleep(waitMs);
    }
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const {
    episodeId,
    savedAt,
    chapter: index,
    voices = DEFAULT_VOICES,
    speechModel,
    password,
  } = req.body ?? {};

  if (!checkAccessPassword(password)) return res.status(401).json({ error: 'invalid password' });
  if (!episodeDir(episodeId)) return res.status(400).json({ error: 'invalid episodeId' });
  if (!SPEECH_MODELS[speechModel]) {
    return res.status(400).json({ error: `unknown speech model: ${speechModel}` });
  }
  if (![voices.A, voices.B].every((v) => SPEECH_VOICES.includes(v))) {
    return res.status(400).json({ error: 'voices must name two of the supported voices' });
  }
  const auth = resolveRouteAuth({ password, provider: 'google' });
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

  const voice = async () => {
    const saved = await readScript(episodeId);
    if (!saved) {
      // The script goes once its episode is saved. A client that never got
      // the last reply asks again, and gets the episode it already paid for.
      const episode = await readEpisode(episodeId);
      return episode
        ? { status: 200, body: { episode } }
        : { status: 404, body: { error: 'this briefing has no script to voice' } };
    }
    // Another tab may have replaced the script with one its reader still has
    // to look at.
    if (saved.savedAt !== savedAt) {
      const error = 'the script was replaced; reload the page to see it';
      return { status: 409, body: { error, code: 'SCRIPT_REPLACED' } };
    }
    // An episode finishes in the voices it was started with, whatever the
    // card says by then: its finished chapters are paid for.
    const started = {
      ...saved,
      voices: saved.voices ?? { A: voices.A, B: voices.B },
      speechModel: saved.speechModel ?? speechModel,
    };
    const { script, savedAt: _, ...details } = started;
    const chapter = script.chapters[index];
    if (!chapter) return { status: 400, body: { error: 'no such chapter' } };
    const sound = { voices: started.voices, model: started.speechModel };
    const keyOf = (c) => chapterKey(c, sound);

    if (!(await readPartUsage(episodeId, keyOf(chapter)))) {
      const { wav, usage } = await voiceChapter(chapter, { ...sound, apiKey: auth.apiKey });
      await keepPaidAudio(() => savePart(episodeId, keyOf(chapter), wav, usage));
    }
    // After the audio, and also when a retry finds the audio already saved.
    if (!saved.voices) await saveScript(episodeId, started);

    const usages = await Promise.all(
      script.chapters.map((c) => readPartUsage(episodeId, keyOf(c)))
    );
    if (usages.some((u) => !u)) return { status: 200, body: { episode: null } };

    const wavs = await Promise.all(script.chapters.map((c) => readPartWav(episodeId, keyOf(c))));
    const { wav, starts, seconds } = joinChapters(wavs);
    const episode = {
      ...details,
      id: episodeId,
      title: script.title,
      createdAt: new Date().toISOString(),
      seconds,
      chapters: script.chapters.map((c, i) => ({ ...c, start: starts[i] })),
      speechUsage: {
        tokensIn: usages.reduce((n, u) => n + u.tokensIn, 0),
        tokensOut: usages.reduce((n, u) => n + u.tokensOut, 0),
      },
    };
    await saveEpisode(episodeId, wav, episode);
    return { status: 200, body: { episode } };
  };

  try {
    const { status, body } = await withEpisodeLock(episodeId, voice);
    return res.status(status).json(body);
  } catch (err) {
    console.error('[podcast-speech] failed:', err);
    if (sendRefusalErrorResponse(res, err)) return undefined;
    if (sendProviderErrorResponse(res, err)) return undefined;
    const { message = 'speech generation failed', code } = err;
    return res.status(500).json({ error: message, ...(code === NOT_SAVED && { code }) });
  }
}
