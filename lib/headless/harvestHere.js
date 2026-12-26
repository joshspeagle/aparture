// A harvest without a server: arXiv is reached through the app's proxy routes,
// which run in this process.

import { fetchAtom } from '../arxiv/fetchAtom.js';
import { harvestOai } from '../arxiv/harvestOai.js';
import { harvest } from '../arxiv/ingest.js';
import { createArxivFetch, ensureDomParser, headlessPassword } from './runtime.js';

export async function harvestHere(window, log) {
  await ensureDomParser();
  const fetchImpl = await createArxivFetch();
  return harvest(window, {
    password: headlessPassword(),
    abortSignal: { aborted: false },
    statusCallback: log,
    harvestOaiImpl: (args) => harvestOai({ ...args, fetchImpl }),
    fetchAtomImpl: (args) => fetchAtom({ ...args, fetchImpl }),
  });
}
