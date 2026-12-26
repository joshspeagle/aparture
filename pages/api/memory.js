import { checkAccessPassword } from '../../lib/auth/checkAccessPassword.js';
import { decodePasswordHeader } from '../../lib/auth/passwordHeader.js';
import { copyFromApp } from '../../lib/memory/copyFromApp.js';
import {
  MemoryFolderError,
  describeFolder,
  getMemoryDir,
  withFolderLock,
} from '../../lib/memory/folder.js';

// The feedback log holds at most what fits in localStorage.
export const config = { api: { bodyParser: { sizeLimit: '10mb' } } };

// GET describes the memory folder. POST copies the browser's profile, notes and
// feedback into it.
export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const isCopy = req.method === 'POST';
  const { password, profile, notes, events, categories } = req.body ?? {};
  const given = isCopy ? password : decodePasswordHeader(req.headers['x-aparture-password']);
  if (!checkAccessPassword(given)) {
    return res.status(401).json({ error: 'Invalid password' });
  }
  if (
    isCopy &&
    !(typeof profile === 'string' && [notes, events, categories].every(Array.isArray))
  ) {
    return res
      .status(400)
      .json({ error: 'The request needs profile, notes, events and categories' });
  }

  const dir = getMemoryDir();
  try {
    const copied = isCopy ? await withFolderLock(() => copyFromApp(dir, req.body)) : undefined;
    return res.status(200).json({ folder: await describeFolder(dir), copied });
  } catch (err) {
    if (err instanceof MemoryFolderError) return res.status(409).json({ error: err.message });
    console.error(`[memory ${req.method}] failed:`, err);
    return res.status(500).json({ error: err.message });
  }
}
