/**
 * Runs `work` after every earlier piece of work with the same name, for work that
 * reads and then writes the same files.
 *
 * @template T
 * @param {string} name
 * @param {() => Promise<T>} work
 * @returns {Promise<T>}
 */
export function inTurn(name, work) {
  // On globalThis because Next may give each route its own copy of this module.
  const last = (globalThis.__apartureQueues ??= {});
  const run = (last[name] ?? Promise.resolve()).then(work);
  last[name] = run.catch(() => {});
  return run;
}
