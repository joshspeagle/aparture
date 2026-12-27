// API route for listing daily runs and briefings, reading a briefing page or
// podcast input, starting or stopping runs, and saving page reactions.
// Authenticates via password (x-aparture-password header on GET, body on POST).

import { checkAccessPassword } from '../../lib/auth/checkAccessPassword.js';
import { decodePasswordHeader } from '../../lib/auth/passwordHeader.js';
import { chooseModels } from '../../lib/daily/askModel.js';
import { RunError, listRuns, readChoice, startRun, stopRun } from '../../lib/daily/runs.js';
import { listBriefings, pageOfBriefing } from '../../lib/daily/briefings.js';
import { podcastInput } from '../../lib/daily/podcastInput.js';
import {
  MemoryFolderError,
  getMemoryDir,
  readConfig,
  requireNamedFolder,
  withFolderLock,
} from '../../lib/memory/folder.js';
import { saveFromPage } from '../../lib/memory/pageReactions.js';
import { readEditable } from '../../lib/memory/reader.js';

// A page holds the figures of its papers, over Next's warning limit for API replies.
export const config = { api: { responseLimit: false } };

/** What a first run still needs, in the words of the page, or null. */
async function missingInput() {
  const dir = getMemoryDir();
  const settings = await requireNamedFolder(dir);
  if (!(await readEditable(dir, 'profile.md')).trim()) return 'profile';
  return settings?.categories?.length ? null : 'categories';
}

const describe = async () => ({ missing: await missingInput(), runs: await listRuns() });

/** The model that writes the briefings, or null when none is set up. */
function writingModel(settings) {
  try {
    return chooseModels(settings?.models, ['writing']).writing;
  } catch {
    return null;
  }
}

const VIEWS = {
  runs: describe,
  choice: async ({ name }) => ({ papers: await readChoice(name) }),
  briefings: async () => {
    await requireNamedFolder(getMemoryDir());
    return { briefings: await listBriefings(getMemoryDir()) };
  },
  page: ({ run }) => pageOfBriefing(getMemoryDir(), run),
  podcast: async ({ run }) => ({
    ...(await podcastInput(getMemoryDir(), run)),
    textModel: writingModel(await readConfig(getMemoryDir())),
  }),
};

class BadRequestError extends Error {}

const ACTIONS = {
  async start({ command, name, limit, latestOnly, read }) {
    if (!['choose', 'brief'].includes(command) || !(Number.isFinite(limit) && limit > 0)) {
      throw new RunError('A run needs a spending limit above $0.');
    }
    if (
      read !== undefined &&
      (!Array.isArray(read) || !read.every((id) => typeof id === 'string'))
    ) {
      throw new BadRequestError('The papers to read must be a list of ids.');
    }
    const missing = name ? null : await missingInput();
    if (missing) throw new RunError(`The memory folder holds no ${missing} yet.`);
    await startRun({ command, name, limit, latestOnly: Boolean(latestOnly), read });
    return describe();
  },
  async stop({ name }) {
    await stopRun(name);
    return describe();
  },
  async read({ name, ids, limit }) {
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
      throw new BadRequestError('The papers to read are missing.');
    }
    return ACTIONS.start({ command: 'brief', name, limit, read: ids });
  },
  async react({ text }) {
    if (!text || typeof text !== 'string') throw new RunError('There are no reactions to save.');
    return withFolderLock(() => saveFromPage(getMemoryDir(), text));
  },
};

// GET ?view=runs|choice shows the runs of `aparture choose` and `brief`, and
// ?view=briefings|page|podcast the briefings in the memory folder. POST starts a run,
// stops it, or saves the reactions from a page.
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
    if (err instanceof BadRequestError) return res.status(400).json({ error: err.message });
    if (err instanceof RunError || err instanceof MemoryFolderError) {
      return res.status(409).json({ error: err.message });
    }
    console.error(`[daily ${key}] failed:`, err);
    return res.status(500).json({ error: err.message });
  }
}
