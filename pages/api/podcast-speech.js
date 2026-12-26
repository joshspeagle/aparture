// Voices one chapter of the script saved for a briefing's episode. The client
// asks for the chapters in order; the request that finds every chapter voiced
// joins them, saves the episode, and returns it. A chapter already on disk is
// never voiced again, and neither is a finished episode.

import { checkAccessPassword } from '../../lib/auth/checkAccessPassword.js';
import { sendProviderErrorResponse } from '../../lib/llm/ProviderError.js';
import { sendRefusalErrorResponse } from '../../lib/llm/RefusalError.js';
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
import { resolveSpeechService } from '../../lib/podcast/speechService.js';
import { chapterKey, joinChapters, voiceChapter } from '../../lib/podcast/voiceChapter.js';
import { DEFAULT_VOICES, OWN_SERVICE_ID, SPEECH_VOICES } from '../../utils/speechModels.js';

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
      return { status: 409, body: { error: 'the script was replaced; reload the page to see it' } };
    }
    // An episode started with Google's voices finishes in them, whatever voices
    // the card names by then: its finished chapters are paid for. Choosing
    // another service instead voices the script there from the start.
    const model = speechModel === OWN_SERVICE_ID ? speechModel : (saved.speechModel ?? speechModel);
    const speech = resolveSpeechService(model, password);
    if (!speech.ok) return { status: speech.status, body: { error: speech.error } };
    const started = {
      ...saved,
      speechModel: model,
      voices: speech.voices ?? saved.voices ?? { A: voices.A, B: voices.B },
    };
    if (!speech.voices && !Object.values(started.voices).every((v) => SPEECH_VOICES.includes(v))) {
      return { status: 400, body: { error: 'voices must name two of the supported voices' } };
    }
    const { script, savedAt: _, ...details } = started;
    const chapter = script.chapters[index];
    if (!chapter) return { status: 400, body: { error: 'no such chapter' } };
    const sound = { voices: started.voices, service: speech.service };
    const keyOf = (c) => chapterKey(c, sound);

    if (!(await readPartUsage(episodeId, keyOf(chapter)))) {
      const { wav, usage } = await voiceChapter(chapter, sound);
      await savePart(episodeId, keyOf(chapter), wav, usage);
      if (!saved.voices && !speech.voices) await saveScript(episodeId, started);
    }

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
    return res.status(500).json({ error: err.message ?? 'speech generation failed' });
  }
}
