#!/usr/bin/env node
// Runs the daily briefing from Node, without the web app. The app starts the same
// commands, and a schedule can. Documented in docs/reference/command-line.md.
//
//   node bin/aparture.mjs brief --limit 5
//   node bin/aparture.mjs help

import fs from 'node:fs';
import path from 'node:path';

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

const BOOLEAN_FLAGS = new Set(['latest', 'help']);

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '-h') {
      flags.help = true;
      continue;
    }
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const name = arg.slice(2);
    const next = rest[i + 1];
    if (BOOLEAN_FLAGS.has(name) || next === undefined || next === '-h' || next.startsWith('--')) {
      flags[name] = true;
    } else {
      flags[name] = next;
      i += 1;
    }
  }
  return { command, flags };
}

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
            --memory <dir>      default APARTURE_MEMORY_DIR or aparture-memory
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
    if (flags[name] === true || flags[name] === '') {
      throw new Error(`${command}: --${name} needs a folder`);
    }
  }
  // A flag without its value is `true`, which Number and Date would accept.
  const limit = flags.limit === true ? NaN : Number(flags.limit ?? 5);
  if (!(Number.isFinite(limit) && limit > 0)) {
    throw new Error(`${command}: --limit is an amount in US dollars, such as 5`);
  }
  const now = new Date(flags.now === true ? NaN : (flags.now ?? Date.now()));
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
    const { fit, strength, reason } = grades.get(id);
    const mark = choice.read.includes(id) ? '*' : ' ';
    const scores = `${fit.toFixed(1)}  ${strength.toFixed(1)}`;
    return [
      `${mark} ${String(i + 1).padStart(2)}  ${id}  ${scores}  ${titles.get(id)}`,
      `      ${reason}`,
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

const ALLOWED_FLAGS = {
  choose: new Set(['run', 'memory', 'latest', 'limit', 'now', 'help']),
  brief: new Set(['run', 'memory', 'latest', 'limit', 'now', 'spacing-ms', 'help']),
};

const COMMANDS = { choose: cmdChoose, brief: cmdBrief };

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (!command || command === 'help' || command === '--help' || command === '-h' || flags.help) {
    process.stdout.write(HELP);
    return;
  }
  const fn = COMMANDS[command];
  if (!fn) {
    process.stderr.write(`unknown command: ${command}\n\n${HELP}`);
    process.exit(2);
  }
  const unknown = Object.keys(flags).filter((name) => !ALLOWED_FLAGS[command].has(name));
  if (unknown.length > 0) {
    process.stderr.write(
      `unknown flag(s) for ${command}: ${unknown.map((name) => `--${name}`).join(', ')}\n\n${HELP}`
    );
    process.exit(2);
  }
  await fn(flags);
}

main().catch((err) => {
  log(`error: ${err.message}`);
  process.exit(1);
});
