# Command line and schedule

`node bin/aparture.mjs brief` makes a briefing without the web page. The app starts the same command, so both share the [memory folder](/use/memory), and every briefing appears in the app's list.

[Install the app](/start/app) and set up a model first. Start the commands in the repository's folder, because they read `.env.local` there. They need no password. A run needs a profile and at least one arXiv category, which are easiest to fill in once in the app.

```bash
node bin/aparture.mjs brief
```

At the end, the command prints the headline, what was missed, the cost, and the place of the page. Open the briefing in the app to react to it.

## Commands

| Command  | Flags                                                               | What it does                                                                            |
| -------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `brief`  | `--run`, `--memory`, `--latest`, `--limit`, `--now`, `--spacing-ms` | Does a whole run                                                                        |
| `choose` | `--run`, `--memory`, `--latest`, `--limit`, `--now`                 | Stops after the choice of papers and prints the list. `brief` then continues from there |

Both call the models that you set, so they can cost money. `node bin/aparture.mjs help` prints this list. If a command does not know a flag, or a flag lacks its value, the command ends before it calls a model.

- **`--limit N`:** The most that the whole run may spend, in US dollars. The default is 5.
- **`--latest`:** Covers only the newest announcement.
- **`--run FOLDER`:** The folder of the run. The default is `reports/runs/<today>`.
- **`--memory FOLDER`:** The memory folder. The default is [`APARTURE_MEMORY_DIR`](/reference/environment#aparture-memory-dir), the folder that you [named](/use/memory#where), or `aparture-memory` in the repository.
- **`--now TIME`:** Leaves out what arXiv announced after the day of this time, such as `2026-12-22T12:00:00Z`. Papers that were revised since then are missing.
- **`--spacing-ms N`:** The time between requests to `arxiv.org`, for debugging. The default is 15 seconds.

## On a schedule {#schedule}

Any scheduler can start `brief`, as long as it starts in the repository's folder. With `cron`, this line runs it at 7:00 every weekday:

```text
0 7 * * 1-5 cd /path/to/aparture && /path/to/node bin/aparture.mjs brief
```

Choose a time after 06:00 UTC. An earlier run [leaves out](/concepts/papers) the newest announcement, because arXiv may still be adding its papers.

In the Windows Task Scheduler, set the program to the full path of `node.exe`, the arguments to `bin/aparture.mjs brief`, and **Start in** to the repository's folder. If you installed Node.js with `fnm`, set the program to `fnm` and the arguments to `exec --using=22 node bin/aparture.mjs brief`. The app does not have to be open.

A second run on the same day finds the day finished and ends without a call.

## When a run stops {#stopped}

The same command continues from the last finished step and pays for no finished step again. On another day, add `--run` with the folder that the message names. <span class="ui-action">Go on with this run</span> in the app does the same.

A run stops at the [spending limit](/reference/settings#spending-limit), when it cannot get or read [more than half of the chosen papers](/concepts/run), or when the provider refuses a call. When you raise `--limit`, the amount that was spent before counts toward it.

## The run's folder {#run-folder}

This is the working folder of a run, `reports/runs/<date>`. The [memory folder](/use/memory) gets the parts that later runs need.

| File                     | What it holds                                                   |
| ------------------------ | --------------------------------------------------------------- |
| `papers/01.json`         | The new papers with their abstracts                             |
| `grades/`                | The grades and reasons, one file for each reply                 |
| `choice.json`            | The ranking, and the papers to read in full                     |
| `text/` and `notes/`     | The text of each chosen paper, and the notes on it              |
| `draft.json`             | The briefing after the last finished step                       |
| `briefing.json`          | The finished briefing                                           |
| `aparture-<date>.html`   | The page                                                        |
| `usage.json`, `run.json` | The tokens of every call, and the cost in US dollars as `spent` |
| `log.txt`, `status.json` | What the run printed, and how it ended                          |

You can delete the folder of a finished run. The app then builds the page from the memory folder, with links in place of the papers' figures.
