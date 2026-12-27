// A briefing's podcast episode; the id is the briefing's.
//   GET           its details, and the script waiting to be voiced, if any
//   GET ?audio=1  the recording
//   PUT           keep a checked script until it is voiced

import { checkAccessPassword } from '../../../lib/auth/checkAccessPassword.js';
import { decodePasswordHeader } from '../../../lib/auth/passwordHeader.js';
import { validateScript } from '../../../lib/podcast/script.js';
import {
  episodeDir,
  readEpisode,
  readEpisodeWav,
  readScript,
  replaceScript,
  withEpisodeLock,
} from '../../../lib/podcast/store.js';

// Ten minutes of WAV is about 29 MB, over Next's warning limit for API replies.
export const config = { api: { responseLimit: false } };

async function get(id, audio, res) {
  if (!audio) {
    // Most briefings have no episode, so "none" is an ordinary answer here.
    const [episode, held] = await Promise.all([readEpisode(id), readScript(id)]);
    return res.status(200).json({ episode, held });
  }
  const wav = await readEpisodeWav(id);
  if (!wav) return res.status(404).json({ error: 'Not found' });
  res.setHeader('Content-Type', 'audio/wav');
  res.setHeader('Cache-Control', 'private, no-cache');
  return res.status(200).send(wav);
}

async function put(id, prepared, res) {
  if (!prepared || typeof prepared !== 'object' || Array.isArray(prepared)) {
    return res.status(400).json({ error: 'invalid prepared payload' });
  }
  const chapters = prepared.script?.chapters;
  if (!Array.isArray(chapters)) {
    return res.status(400).json({ error: 'invalid script: chapters must be an array' });
  }
  // The script went through the browser, which checked it with its papers. Its
  // form is checked again before it can be billed.
  const listed = chapters.flatMap((c) => (Array.isArray(c?.paperIds) ? c.paperIds : []));
  const { script, errors } = validateScript(prepared.script, { paperIds: listed });
  if (errors.length > 0) return res.status(400).json({ error: `invalid script: ${errors[0]}` });
  const { savedAt, date, lengthNote, textModel, textUsage, editError, check, checkError } =
    prepared;
  await withEpisodeLock(id, () =>
    replaceScript(id, {
      script,
      savedAt,
      date,
      lengthNote,
      textModel,
      textUsage,
      editError,
      check,
      checkError,
    })
  );
  return res.status(200).json({ ok: true });
}

export default async function handler(req, res) {
  const { id, audio } = req.query;
  if (req.method !== 'GET' && req.method !== 'PUT') {
    res.setHeader('Allow', 'GET, PUT');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!episodeDir(id)) return res.status(400).json({ error: 'Invalid id' });
  const password =
    req.method === 'GET'
      ? decodePasswordHeader(req.headers?.['x-aparture-password'])
      : req.body?.password;
  if (!checkAccessPassword(password)) return res.status(401).json({ error: 'Invalid password' });

  try {
    return await (req.method === 'GET' ? get(id, audio, res) : put(id, req.body?.prepared, res));
  } catch (err) {
    console.error('[episodes] failed:', err);
    return res.status(500).json({ error: err.message });
  }
}
