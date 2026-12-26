import { checkAccessPassword } from '../../lib/auth/checkAccessPassword.js';
import { decodePasswordHeader } from '../../lib/auth/passwordHeader.js';
import {
  RunError,
  listRuns,
  readChoice,
  readPage,
  startRun,
  stopRun,
} from '../../lib/daily/runs.js';
import {
  MemoryFolderError,
  describeFolder,
  getMemoryDir,
  withFolderLock,
} from '../../lib/memory/folder.js';
import { saveFromPage } from '../../lib/memory/pageReactions.js';

// A page holds the figures of its papers, over Next's warning limit for API replies.
export const config = { api: { responseLimit: false } };

async function hasProfile() {
  const { exists, profile } = await describeFolder(getMemoryDir());
  return Boolean(exists && profile.trim());
}

const describe = async () => ({ isReady: await hasProfile(), runs: await listRuns() });

const VIEWS = {
  runs: describe,
  choice: async ({ name }) => ({ papers: await readChoice(name) }),
  page: async ({ name }) => ({ html: await readPage(name) }),
};

const ACTIONS = {
  async start({ command, name, limit, latestOnly, read }) {
    if (!['choose', 'brief'].includes(command) || !(Number.isFinite(limit) && limit > 0)) {
      throw new RunError('A run needs a spending limit above $0.');
    }
    if (!name && !(await hasProfile())) {
      throw new RunError('The memory folder holds no profile yet.');
    }
    await startRun({ command, name, limit, latestOnly: Boolean(latestOnly), read });
    return describe();
  },
  async stop({ name }) {
    await stopRun(name);
    return describe();
  },
  async read({ name, ids, limit }) {
    if (!Array.isArray(ids)) throw new RunError('The papers to read are missing.');
    return ACTIONS.start({ command: 'brief', name, limit, read: ids });
  },
  async react({ text }) {
    if (!text || typeof text !== 'string') throw new RunError('There are no reactions to save.');
    return withFolderLock(() => saveFromPage(getMemoryDir(), text));
  },
};

// GET ?view=runs|choice|page shows the runs of `aparture choose` and `brief`. POST
// starts one, stops it, or saves the reactions from its page.
export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const isGet = req.method === 'GET';
  const { password, action, ...body } = req.body ?? {};
  const given = isGet ? decodePasswordHeader(req.headers['x-aparture-password']) : password;
  if (!checkAccessPassword(given)) return res.status(401).json({ error: 'Invalid password' });

  const [table, key, input] = isGet ? [VIEWS, req.query.view, req.query] : [ACTIONS, action, body];
  if (!Object.hasOwn(table, key)) return res.status(400).json({ error: 'Unknown request' });
  try {
    return res.status(200).json(await table[key](input));
  } catch (err) {
    if (err instanceof RunError || err instanceof MemoryFolderError) {
      return res.status(409).json({ error: err.message });
    }
    console.error(`[daily ${key}] failed:`, err);
    return res.status(500).json({ error: err.message });
  }
}
