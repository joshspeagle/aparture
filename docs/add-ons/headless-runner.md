# The command line

`node bin/aparture.mjs` runs the daily briefing without the web app. The app starts the same commands, and a schedule can start them too. The runs share the [memory folder](/add-ons/agent-skill#the-memory-folder), so every briefing appears in the app's list.

## Setup

Complete [Install](/getting-started/install) and add a provider key to `.env.local`. Start the commands in the repository's folder, because they read `.env.local` there. They do not need `ACCESS_PASSWORD`.

A run needs a profile and at least one arXiv category in the memory folder. The easiest way is to fill in the <span class="ui-action">Profile</span> and <span class="ui-action">Settings</span> pages of the app once.

## Commands

| Command  | Flags                                                               | What it does                                                                                                                                    |
| -------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `choose` | `--run`, `--memory`, `--latest`, `--limit`, `--now`                 | Fetches the new papers, grades every abstract, ranks the best, and chooses the ones to read in full. It prints the list.                        |
| `brief`  | `--run`, `--memory`, `--latest`, `--limit`, `--now`, `--spacing-ms` | Does what `choose` does, then reads the chosen papers, writes and checks the briefing, builds its page, and saves the run in the memory folder. |

Both commands call paid models. `node bin/aparture.mjs help` prints this list in the terminal.

- **`--run FOLDER`:** The folder of the run. The default is `reports/runs/<today>`.
- **`--memory FOLDER`:** The memory folder. The default is [`APARTURE_MEMORY_DIR`](/reference/environment#aparture-memory-dir), or `aparture-memory` in the repository.
- **`--latest`:** Covers the newest announcement alone.
- **`--limit N`:** The most that the whole run may spend, in US dollars. The default is 5.
- **`--now TIME`:** Leaves out what arXiv announced after the day of this time, such as `2026-12-22T12:00:00Z`. Papers that were revised since then are missing.
- **`--spacing-ms N`:** The time between requests to `arxiv.org`, for tests. The default is 15 seconds, as arXiv's `robots.txt` asks.

## A daily briefing

```bash
node bin/aparture.mjs brief
```

[How a run works](/concepts/pipeline) describes the steps. At the end, the command prints the headline, what was missed, the cost, and the place of the page. The page is `aparture-<date>.html` in the run's folder.

Open the briefing in the app to react to it, because the app can save your reactions. A page that you open as a file has a button that copies them as text for the chat of an agent with the skill.

To look at the choice of papers first, run `choose`. Then run `brief`, which goes on from the same folder. `choose` alone saves nothing in the memory folder, so without `brief` the next run fetches the same papers again.

## When a run stops

The same command goes on from the last finished step and pays for no finished step again. On another day, add `--run` with the folder that the message names. The app also shows a stopped run, with the button <span class="ui-action">Go on with this run</span>.

These are common reasons for a stop:

- **The spending limit:** Run the command again with a higher `--limit`. The amount that was spent before counts toward it.
- **arXiv could not be reached** for more than half of the chosen papers.
- **The provider refused a call**, for example because the credit is used up.

A second run on the same day finds the day finished and ends without a call. For another run on that day, name a new folder with `--run`.

## The run's folder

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

[`APARTURE_REPORTS_DIR`](/reference/environment#aparture-reports-dir) moves the `reports` folder.

## On a schedule

Any scheduler can start `brief`, as long as it starts in the repository's folder. With `cron`, this line runs it at 7:00 every weekday:

```text
0 7 * * 1-5 cd /path/to/aparture && /path/to/node bin/aparture.mjs brief
```

In the Windows Task Scheduler, set the program to `node`, the arguments to `bin/aparture.mjs brief`, and **Start in** to the repository's folder.

The app does not have to be open. A run that a schedule started appears on the <span class="ui-action">Daily briefing</span> page like any other.

## Next

- [How a run works](/concepts/pipeline)
- [Running as an agent skill](/add-ons/agent-skill)
- [Prompts](/reference/prompts)
