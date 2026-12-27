// API route for reading and updating the shared memory folder: profile.md,
// learned.md, config.json settings, profile history, the folder's place, and legacy data import.
// Authenticates via password (x-aparture-password header on GET, body on POST).

import { checkAccessPassword } from '../../lib/auth/checkAccessPassword.js';
import { decodePasswordHeader } from '../../lib/auth/passwordHeader.js';
import { chooseModels } from '../../lib/daily/askModel.js';
import { checkCategories } from '../../lib/daily/fetchNew.js';
import { copyFromApp } from '../../lib/memory/copyFromApp.js';
import {
  MemoryFolderError,
  finishedRuns,
  getMemoryDir,
  readConfig,
  readReactions,
  savePlace,
  isNamedFolder,
  withFolderLock,
} from '../../lib/memory/folder.js';
import { countPastBriefings } from '../../lib/memory/pastBriefings.js';
import {
  FULL_READS,
  profileHistory,
  readEarlierProfile,
  readEditable,
  saveEditable,
  saveSettings,
} from '../../lib/memory/reader.js';
import { getModel } from '../../utils/models.js';

// What a browser kept is at most what fits in localStorage.
export const config = { api: { bodyParser: { sizeLimit: '10mb' } } };

/** The model that each step takes by default, and what keeps the chosen ones from working. */
function describeModels(named) {
  const attempt = (choose) => {
    try {
      return { models: choose() };
    } catch (err) {
      return { problem: err.message };
    }
  };
  return {
    defaults: attempt(() => chooseModels()).models ?? {},
    modelProblem: attempt(() => chooseModels(named)).problem,
  };
}

/** Everything that the Profile and Settings pages show. */
async function describe(dir) {
  const settings = await readConfig(dir);
  const { categories = [], fullReads = FULL_READS, models = {} } = settings ?? {};
  const [profile, learned, history, runs, reactions, pastBriefings] = await Promise.all([
    readEditable(dir, 'profile.md'),
    readEditable(dir, 'learned.md'),
    profileHistory(dir),
    finishedRuns(dir),
    readReactions(dir),
    countPastBriefings(dir),
  ]);
  return {
    dir,
    isFixed: Boolean(process.env.APARTURE_MEMORY_DIR),
    isNamed: isNamedFolder(dir),
    exists: settings !== null,
    settings: { categories, fullReads, models },
    ...describeModels(models),
    profile,
    learned,
    history,
    runs: runs.length,
    newestRun: runs.at(-1) ?? null,
    reactions: reactions.length,
    pastBriefings,
  };
}

const isTexts = (list) => Array.isArray(list) && list.every((item) => typeof item === 'string');

/** A request that the form cannot send. */
class BadRequestError extends Error {}

function need(isGood, what) {
  if (!isGood) throw new MemoryFolderError(`The request needs ${what}.`);
}

const ACTIONS = {
  async save(dir, { file, text, before }) {
    need(typeof text === 'string' && typeof before === 'string', 'text and before');
    await saveEditable(dir, file, text, before);
  },
  async settings(dir, { categories, fullReads, models }) {
    if (categories !== undefined) {
      need(isTexts(categories), 'categories');
      if (categories.length > 0) checkCategories(categories);
    }
    if (fullReads !== undefined) need(Number.isSafeInteger(fullReads) && fullReads > 0, 'a number');
    if (models !== undefined) {
      if (
        !models ||
        typeof models !== 'object' ||
        Array.isArray(models) ||
        !Object.values(models).every(
          (model) => model === '' || (typeof model === 'string' && getModel(model))
        )
      ) {
        throw new BadRequestError('The request needs known models.');
      }
    }
    const change = { categories, fullReads, models };
    const given = Object.entries(change).filter(([, value]) => value !== undefined);
    await saveSettings(dir, Object.fromEntries(given));
  },
  async place(_dir, { folder }) {
    need(typeof folder === 'string' && folder.trim(), 'a folder');
    await savePlace(folder);
  },
  async copy(dir, input) {
    const { profile, notes, events, categories, unsaved } = input;
    need(
      typeof profile === 'string' && [notes, events, categories, unsaved].every(Array.isArray),
      'profile, notes, events, categories and unsaved'
    );
    return { copied: await copyFromApp(dir, input) };
  },
};

// GET describes the memory folder, and with ?profile=NAME returns an earlier profile.
// POST saves the profile, the rules or the settings, or copies what an older version of
// the app kept.
export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const isGet = req.method === 'GET';
  const { password, action, ...input } = req.body ?? {};
  const given = isGet ? decodePasswordHeader(req.headers['x-aparture-password']) : password;
  if (!checkAccessPassword(given)) return res.status(401).json({ error: 'Invalid password' });
  if (!isGet && !Object.hasOwn(ACTIONS, String(action))) {
    return res.status(400).json({ error: 'Unknown request' });
  }

  let dir;
  try {
    // A new place is how the reader gets out of one that cannot be used.
    dir = action === 'place' ? null : getMemoryDir();
    if (isGet && req.query?.profile) {
      return res.status(200).json({ text: await readEarlierProfile(dir, req.query.profile) });
    }
    const work = () => ACTIONS[action](dir, input);
    const done = isGet ? {} : await (dir ? withFolderLock(work) : work());
    return res.status(200).json({ memory: await describe(getMemoryDir()), ...done });
  } catch (err) {
    if (err instanceof BadRequestError) return res.status(400).json({ error: err.message });
    if (err instanceof MemoryFolderError) {
      const fresh = !isGet && dir ? await describe(dir).catch(() => null) : null;
      return res
        .status(409)
        .json(fresh ? { error: err.message, memory: fresh } : { error: err.message });
    }
    console.error(`[memory ${action ?? 'GET'}] failed:`, err);
    return res.status(500).json({ error: err.message });
  }
}
