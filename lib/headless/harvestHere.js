// A harvest without a server: arXiv is reached through the app's proxy routes,
// which run in this process.

import { untilAborted } from '../abort.js';
import { fetchAtom } from '../arxiv/fetchAtom.js';
import { harvestOai } from '../arxiv/harvestOai.js';
import { harvest } from '../arxiv/ingest.js';
import { createArxivFetch, ensureDomParser, headlessPassword } from './runtime.js';

export async function harvestHere(window, { log, signal = { aborted: false } }) {
  await ensureDomParser();
  const fetchPage = await createArxivFetch();
  // The routes do not hear the signal, and an answer can take a minute.
  const fetchImpl = (...request) => untilAborted(fetchPage(...request), signal);
  return harvest(window, {
    password: headlessPassword(),
    abortSignal: signal,
    statusCallback: log,
    harvestOaiImpl: (args) => harvestOai({ ...args, fetchImpl }),
    fetchAtomImpl: (args) => fetchAtom({ ...args, fetchImpl }),
  });
}
