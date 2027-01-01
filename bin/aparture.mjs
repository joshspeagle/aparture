#!/usr/bin/env node
// Runs the daily briefing from Node, without the web app. The app starts the same
// commands, and a schedule can. Documented in docs/reference/command-line.md.
//
//   node bin/aparture.mjs brief --limit 5
//   node bin/aparture.mjs help

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

// The code prints its progress with console.log, which belongs on stderr.
console.log = (...args) => console.error(...args);

// lib/ is ESM without "type": "module" in package.json (postcss.config.js
// is CommonJS), so Node detects the syntax per file and warns once per
// file. The warning is noise here.
const emitWarning = process.emitWarning.bind(process);
process.emitWarning = (warning, ...rest) => {
  const code = typeof rest[0] === 'object' ? rest[0]?.code : rest[1];
  if (code === 'MODULE_TYPELESS_PACKAGE_JSON') return;
  emitWarning(warning, ...rest);
};

const log = (...args) => console.error('[aparture]', ...args);

const HELP = `aparture <command> [flags]

Commands:
  choose    Fetch the papers announced since the last run in the memory
            folder, grade every abstract by the agent skill's rules, rank the
            best, and choose the ones to read in full. It calls paid models
            with the keys in .env.local. After a stop, the same command goes
            on from there, on another day with --run. It prints the list and
            writes the result to <run dir>/choice.json.
            --run <run dir>     default runs/<today> in the reports folder
            --memory <dir>      default APARTURE_MEMORY_DIR, the named folder, or aparture-memory
            --latest            the newest announcement alone
            --limit N           stop before a call that could pass N US dollars
                                for the whole run (default 5)
            --now <time>        leave out what was announced after this time
  brief     A whole daily run: what choose does, then read the chosen papers in
            full, write and check the briefing, build its page, and save the run
            in the memory folder. It goes on from a finished choose, and after a
            stop. It prints where the page is.
            --run, --memory, --latest, --limit, --now   as for choose
            --spacing-ms N      gap between arxiv.org requests (default 15 s,
                                per arxiv.org/robots.txt)
  help      Show this message.
`;

// arxiv.org asks crawlers for 15 s between requests (robots.txt). Tests and
// one-off debugging can pass --spacing-ms to shorten it.
function pageSpacing(flags) {
  if (flags['spacing-ms'] === undefined) return undefined;
  const ms = Number(flags['spacing-ms']);
  if (!/^\d+$/.test(flags['spacing-ms'])) {
    throw new Error('--spacing-ms takes a whole number of milliseconds.');
  }
  return () => ms;
}

/** Runs `work` with the options that `choose` and `brief` share. */
async function runToday(command, flags, work) {
  const { getMemoryDir } = await import('../lib/memory/folder.js');
  const { LOG_FILE } = await import('../lib/daily/files.js');
  const { localDateStr } = await import('../lib/dates.js');
  const { getColdStoreDir } = await import('../lib/persistence/coldStore.js');
  // The keys and settings that the web app reads.
  if (fs.existsSync('.env.local')) process.loadEnvFile('.env.local');

  for (const name of ['run', 'memory']) {
    if (flags[name] === '') throw new Error(`${command}: --${name} needs a folder`);
  }
  const limit = Number(flags.limit ?? 5);
  if (!(Number.isFinite(limit) && limit > 0)) {
    throw new Error(`${command}: --limit is an amount in US dollars, such as 5`);
  }
  const now = new Date(flags.now ?? Date.now());
  if (Number.isNaN(now.getTime())) {
    throw new Error(`${command}: --now is a time, such as 2026-12-22T12:00:00Z`);
  }
  const runDir = flags.run ?? path.join(getColdStoreDir('runs'), localDateStr(now));
  // The web app shows the last lines of a run, whoever started it.
  const note = (line) => {
    log(line);
    fs.appendFileSync(path.join(runDir, LOG_FILE), `${line}\n`);
  };
  let result;
  try {
    result = await work({
      memoryDir: flags.memory ?? getMemoryDir(),
      runDir,
      limit,
      latestOnly: Boolean(flags.latest),
      now,
      log: note,
    });
  } catch (err) {
    // The default folder changes with the day.
    if (fs.existsSync(path.join(runDir, 'papers')))
      log(`To go on with this run, add --run ${runDir}`);
    throw err;
  }
  if (!result) log('No new papers since the last run.');
  return result && { ...result, runDir };
}

async function cmdChoose(flags) {
  const { chooseToday } = await import('../lib/daily/run.js');
  const result = await runToday('choose', flags, chooseToday);
  if (!result) return;
  const { day, choice, grades, runDir } = result;
  const titles = new Map(day.papers.map((p) => [p.id, p.title]));
  const lines = choice.order.flatMap((id, i) => {
    const { fit, strength, reason, strengthReason } = grades.get(id);
    const mark = choice.read.includes(id) ? '*' : ' ';
    const scores = `${fit.toFixed(1)}  ${strength.toFixed(1)}`;
    return [
      `${mark} ${String(i + 1).padStart(2)}  ${id}  ${scores}  ${titles.get(id)}`,
      `      ${reason}`,
      ...(strengthReason ? [`      ${strengthReason}`] : []),
    ];
  });
  const text = [
    `${day.papers.length} papers. The best ${choice.order.length} follow, each with its Fit and ` +
      `Strength. A star marks the ${choice.read.length} to read in full.`,
    ...lines,
    ...choice.gaps,
    `Cost: $${choice.spent.toFixed(2)}. Files: ${runDir}`,
  ];
  console.error(text.join('\n'));
}

async function cmdBrief(flags) {
  const { briefToday } = await import('../lib/daily/brief.js');
  const spacing = pageSpacing(flags); // Without the flag, openArxivPages has its own.
  const result = await runToday('brief', flags, (options) => briefToday({ ...options, spacing }));
  if (!result) return;
  const { briefing, page, spent } = result;
  const text = [
    briefing.headline,
    ...briefing.gaps,
    `Cost: $${spent.toFixed(2)}. The briefing: ${page}`,
  ];
  console.error(text.join('\n'));
}

const TEXT = { type: 'string' };
const RUN_FLAGS = { run: TEXT, memory: TEXT, latest: { type: 'boolean' }, limit: TEXT, now: TEXT };
const COMMANDS = {
  choose: { work: cmdChoose, options: RUN_FLAGS },
  brief: { work: cmdBrief, options: { ...RUN_FLAGS, 'spacing-ms': TEXT } },
};

/** Ends a command that is not understood, before it can cost money. */
function refuse(message) {
  process.stderr.write(`${message}\n\n${HELP}`);
  process.exit(2);
}

async function main() {
  const words = process.argv.slice(2);
  const [command, ...args] = words;
  if (!command || command === 'help' || words.includes('--help') || words.includes('-h')) {
    process.stdout.write(HELP);
    return;
  }
  if (!Object.hasOwn(COMMANDS, command)) refuse(`unknown command: ${command}`);
  const { work, options } = COMMANDS[command];
  let flags;
  try {
    ({ values: flags } = parseArgs({ args, options }));
  } catch (err) {
    refuse(`${command}: ${err.message}`);
  }
  await work(flags);
}

main().catch((err) => {
  log(`error: ${err.message}`);
  process.exit(1);
});
