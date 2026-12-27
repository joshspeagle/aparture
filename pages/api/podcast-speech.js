// Voices a chapter of the script saved for a briefing's episode. The client
// asks for the chapters in order, and again for the same one while the reply says
// `more`; the request that finds every chapter voiced joins them, saves the
// episode, and returns it. Audio already on disk is
// never voiced again, and neither is a finished episode.

import { sleep } from '../../lib/analyzer/rateLimit.js';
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
import { chapterParts, joinChapters, voicePart } from '../../lib/podcast/voiceChapter.js';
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
  if (!Number.isInteger(index) || index < 0) {
    return res.status(400).json({ error: 'invalid chapter index' });
  }
  if (
    !voices ||
    typeof voices !== 'object' ||
    Array.isArray(voices) ||
    typeof voices.A !== 'string' ||
    typeof voices.B !== 'string'
  ) {
    return res.status(400).json({ error: 'invalid voices' });
  }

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
    // An episode started with Google's voices finishes in them, whatever voices
    // the card names by then: its finished chapters are paid for. Choosing
    // another service instead voices the script there from the start.
    const model = SPEECH_MODELS[speechModel]?.envVoices
      ? speechModel
      : (saved.speechModel ?? speechModel);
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
    const parts = script.chapters.map((c) => chapterParts(c, sound));
    const missing = [];
    for (const part of parts[index]) {
      if (!(await readPartUsage(episodeId, part.key))) missing.push(part);
    }
    // One part per request, so that each has the client's retries to itself.
    if (missing.length > 0) {
      const [part] = missing;
      const { wav, usage } = await voicePart(part, speech.service);
      await keepPaidAudio(() => savePart(episodeId, part.key, wav, usage));
    }
    // After the audio, and also when a retry finds the audio already saved.
    if (!saved.voices && !speech.voices) await saveScript(episodeId, started);
    if (missing.length > 1) return { status: 200, body: { episode: null, more: true } };

    const usages = await Promise.all(parts.flat().map(({ key }) => readPartUsage(episodeId, key)));
    if (usages.some((u) => !u)) return { status: 200, body: { episode: null } };

    const wavs = await Promise.all(
      parts.map((chapter) => Promise.all(chapter.map(({ key }) => readPartWav(episodeId, key))))
    );
    const { wav, starts, seconds } = joinChapters(wavs);
    const total = (count) => usages.reduce((n, u) => n + (u[count] ?? 0), 0);
    const episode = {
      ...details,
      id: episodeId,
      title: script.title,
      createdAt: new Date().toISOString(),
      seconds,
      chapters: script.chapters.map((c, i) => ({ ...c, start: starts[i] })),
      speechUsage: {
        tokensIn: total('tokensIn'),
        tokensOut: total('tokensOut'),
        characters: total('characters'),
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
