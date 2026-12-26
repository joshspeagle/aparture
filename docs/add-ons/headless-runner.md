# The headless runner

`bin/aparture.mjs` runs the mechanical steps of a briefing from the command line, without the web application. It harvests arXiv, saves full texts, checks a briefing against its sources, and renders a page. These commands make no model calls, so you or an agent have to write the grades, reports, and briefing between their steps.

Two commands call the models of your provider and follow the rules of the [agent skill](/add-ons/agent-skill). `brief` runs a whole day, from arXiv's list to a finished page ([A daily briefing](#a-daily-briefing)). `choose` does the first half of that and stops after choosing the papers to read ([Choosing papers](#choosing-papers)).

The earlier [agent skill](/add-ons/agent-skill) worked through these commands. The current skill has its own scripts and does not use them.

## Setup

Complete the Node.js and `npm ci` steps in [Install](/getting-started/install). The runner needs the full installation, because it uses `jsdom`, `pdf.js`, and `@napi-rs/canvas`. It does not need `ACCESS_PASSWORD`. Only `choose` and `brief` need a provider API key.

- **`ARXIV_CONTACT_EMAIL` (optional):** Set it in the shell, and the runner sends the address to arXiv with each request ([Environment variables](/reference/environment#arxiv-contact-email)).
- **`pdftotext` (optional):** Install Poppler, and `enrich` also extracts text from papers that arXiv offers as a PDF alone.

## Commands

Every command writes JSON to `--out` or to standard output, and its progress to standard error. `render` writes HTML, and `choose` and `brief` write their files to the run's folder. `node bin/aparture.mjs help` prints this list in the terminal.

| Command    | Flags                                                                                                                                     | What it does                                                                                                                                                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `fetch`    | `--config` or `--categories`, `--days`, `--latest-only`, `--semantics`, `--seen`, `--keep-duplicates`, `--chunks`, `--chunk-dir`, `--out` | Harvests every announcement since the last recorded run, up to 30 days back, and leaves out papers in `seen.json`. `--chunks N` also writes `N` text files of abstracts. |
| `enrich`   | `--in`, `--ids` or `--ids-file`, `--out-dir`, `--figures`, `--with-appendix`, `--spacing-ms`, `--out`                                     | Saves the full text and figure list of the chosen papers, with 15 seconds between requests to arXiv. Without a web version, it saves the PDF.                            |
| `validate` | `--run`, `--state`, `--out`                                                                                                               | Checks `briefing.json` against the run's files, and exits with code 1 when a check fails.                                                                                |
| `render`   | `--run`, `--state`, `--model`, `--standalone`, `--out`                                                                                    | Writes the briefing's page. `--standalone` makes a full HTML document that opens in a browser.                                                                           |
| `record`   | `--run`, `--state`, `--prune-run`                                                                                                         | Adds the harvested papers to `seen.json` for 90 days and archives the briefing. `--prune-run` deletes the harvest, the chunks, and the PDFs.                             |
| `ingest`   | `--docs`, `--state`                                                                                                                       | Adds feedback documents from a published page to `feedback.jsonl`. Running it again adds nothing twice.                                                                  |
| `notes`    | `--state`, `--scope`, `--init`                                                                                                            | Prints the editorial notes in `learned.md`, or creates its three sections.                                                                                               |
| `choose`   | `--run`, `--memory`, `--latest`, `--limit`, `--now`                                                                                       | Fetches the new papers, grades every abstract, and chooses the ones to read in full. It calls paid models.                                                               |
| `brief`    | `--run`, `--memory`, `--latest`, `--limit`, `--now`, `--spacing-ms`                                                                       | Runs `choose`, reads the chosen papers in full, writes and checks the briefing, builds its page, and saves the run in the memory folder. It calls paid models.           |
| `figure`   | `--pdf`, `--label`, `--out`                                                                                                               | Crops a labelled figure from a PDF and prints its page and caption.                                                                                                      |

## A run

`<state>` is the folder that lasts between runs, and `$RUN` is the folder of one day, such as `<state>/runs/2026-12-26`:

```bash
node bin/aparture.mjs fetch --config <state>/config.json --seen <state>/seen.json --out $RUN/candidates.json --chunks 4
# Grade the abstracts into $RUN/triage/, and choose papers in $RUN/selection.json.
node bin/aparture.mjs enrich --in $RUN/candidates.json --ids 2612.00001,2612.00002 --out-dir $RUN/papers --out $RUN/enrich.json
# Write $RUN/reports/ and $RUN/briefing.json.
node bin/aparture.mjs validate --run $RUN --state <state>
node bin/aparture.mjs render --run $RUN --state <state> --standalone
node bin/aparture.mjs record --run $RUN --state <state>
```

The state folder holds `config.json` (with `categories` and `daysBack`), `seen.json`, `profile.md`, `learned.md`, `feedback.jsonl`, and `briefings/`. Start `seen.json` with `{}`.

### Files to write between the commands

- **`triage/*.json`:** `{ "papers": [{ "id", "verdict" }] }`, where the verdict is `YES`, `MAYBE`, or `NO`. The app's own criteria are in `prompts/rubric-filter.md` and `prompts/rubric-scoring.md`.
- **`selection.json`:** `{ "read": [{ "id" }], "stats": { "harvested", "yes", "maybe" } }`. `read` lists the papers of the briefing. `stats` is optional.
- **`reports/<id>.json` (optional):** `summary`, `method`, `limitations`, `keyResult.claim`, and `code.url`. The page uses them for its question box and its code link.
- **`audit.json` (optional):** the reply to `prompts/check-briefing.md`. When an audit leads to changes, rename the file to `audit-round1.json`, `audit-round2.json`, and so on before the next audit. The page then reports every round.
- **`briefing.json`:** the briefing in the form below.

In file names, an underscore replaces the slash of an old-style ID, so the report on `hep-th/9901001` is `hep-th_9901001.json`.

### `briefing.json`

Every key is required. `lib/briefing/v2/schema.js` holds the exact rules.

```json
{
  "version": 2,
  "date": "2026-12-26",
  "headline": "string",
  "lede": "string",
  "readFirst": { "id": "2612.00001", "why": "string" },
  "themes": [{ "title": "string", "argument": "string", "paperIds": ["2612.00001"] }],
  "papers": [
    {
      "id": "2612.00001",
      "title": "the exact arXiv title",
      "authors": "First Author, Second Author et al.",
      "tier": "read",
      "score": 7.9,
      "pitch": "string",
      "whyYou": "string",
      "result": { "text": "string", "quote": "a sentence copied from the paper" },
      "method": "string",
      "caveat": "string",
      "figure": { "id": "S2.F1", "caption": "string" },
      "readingMinutes": 35,
      "because": null,
      "becauseRefs": []
    }
  ],
  "nearMisses": [{ "id": "2612.00003", "line": "string" }],
  "notes": {
    "learned": "",
    "questions": [{ "id": "q1", "text": "string", "options": ["Yes", "No"] }],
    "proposals": [
      {
        "id": "p1",
        "target": "profile",
        "edit": { "type": "insert", "anchor": "text in profile.md", "content": "new text" },
        "rationale": "string",
        "evidence": ["2612.00001", "comment 2026-12-24"]
      }
    ]
  }
}
```

- `tier` is `read`, `skim`, or `radar`. `figure` can be `null`.
- `because` says which earlier reaction brought a paper in. `becauseRefs` then lists arXiv IDs from `feedback.jsonl`, `comment YYYY-MM-DD`, or `answer <question id> YYYY-MM-DD`.
- `edit.type` is `insert`, `replace`, or `delete`, and `target` is `profile` or `learned`.

## Choosing papers

```bash
node bin/aparture.mjs choose
```

`choose` reads your categories, profile, rules, and reactions from the [memory folder](/add-ons/agent-skill#the-memory-folder) that you share with the agent skill. It works in three steps:

1. **Fetch:** It gets every paper announced since the last run in the folder, up to 30 days back, and leaves out the papers that a run of the last 90 days screened. A first run covers the newest announcement alone, and `--latest` limits any run to it. With `--now` and an earlier time, such as `2026-12-22T12:00:00Z`, it leaves out what arXiv announced after that day. Papers that were revised since then are missing.
2. **Grade:** A model reads every abstract once, in groups of about 40, and gives separate grades for Fit and Strength. Under each abstract it sees the two closest earlier papers with your reactions to them.
3. **Choose:** A second call puts up to 60 of the best papers in order, and chooses up to `fullReads` of them to read in full. Papers with a Fit below 5 are never chosen.

The models get the text of the skill's own `rules/grading.md`, so a change to that file changes both.

- **Models:** By default, `choose` uses the scoring and briefing models of the first provider with a key in `.env.local`, in the order Google, Anthropic, OpenAI, xAI, and OpenRouter. To choose others, add `"models": { "grading": "...", "ranking": "..." }` to `config.json` in the memory folder, with the model IDs from [Model selection](/concepts/model-selection).
- **Cost:** `--limit` sets the most that a run can spend, $5 by default. A call that could pass the limit is not sent. The check allows 10,000 tokens for each reply, so a longer one can still take the run over it. A model without a known price is not counted.
- **Files:** The run's folder is `reports/runs/<today>`, or the one that you give with `--run`. [`APARTURE_REPORTS_DIR`](/reference/environment#aparture-reports-dir) moves the `reports` folder. It holds the papers, the grades, the choice in `choice.json`, and the tokens of every call in `usage.json`. When a run stops, the same command goes on from the grades that it saved. On another day, add `--run` with the folder that the message names.

`choose` does not save the run in the memory folder, so the next run fetches the same papers again. `brief` goes on from the same folder and saves it.

## A daily briefing

```bash
node bin/aparture.mjs brief
```

`brief` does what `choose` does, and then four more steps:

1. **Read:** It gets the chosen papers from arXiv, 15 seconds apart, and a model writes notes on each. It takes the web version, or the text of the PDF when there is none. A text over 300,000 characters is cut, and the page then says that the paper was read in part.
2. **Write:** A model writes the briefing from the notes, the abstracts of the next papers, and your notes on earlier papers that are close to today's.
3. **Check:** Code looks for every number, quote and arXiv ID of the briefing in the notes and the papers, by the same rules as the skill. One model then compares the text with its sources, and another call sees the page alone and says where it lost the thread. The writer corrects what they find. A quote that still isn't in its paper is removed. The page names every other problem that is left.
4. **Save:** It builds the page `aparture-<date>.html` in the run's folder, and saves the grades, the notes and the briefing in the memory folder. The next run starts after the announcements that this one covered.

The page uses the skill's layout. When you open it from the app, <span class="ui-action">Save</span> adds your reactions to the memory folder. When you open the file itself, copy them into the chat of an agent that has the skill. The page shows a paper's own figure when the license allows a copy, and links to it otherwise. Drawings made for the page, proposed edits to your profile, and questions come from the skill alone.

- **Models:** The full reads use the PDF model of [the provider's defaults](/concepts/model-selection), the briefing uses the briefing model, and the checks use the scoring model. In `config.json`, `models` can also name `reading`, `writing` and `checking`.
- **Cost:** The same `--limit` covers the whole run. The check allows 5,000 tokens for the notes on a paper and 20,000 for the briefing and for each correction of it. Before the first full read, `brief` sets money aside for the briefing and its checks. When the rest pays for fewer than 10 of the chosen papers, or for fewer than all of a shorter list, it stops and says so. When it pays for 10 or more, it reads those and names the others on the page.
- **After a stop:** The same command goes on from the last finished step. When arXiv cannot be reached for more than half of the chosen papers, or the model writes no usable notes on more than half of them, the run stops, and you can start it again later. Nothing is saved in the memory folder until the page is built.

### From the app

<span class="ui-action">Daily briefing</span> in the sidebar starts the same run with a spending limit, shows its progress, and opens the finished pages. The run is a process of its own on the computer that runs the app, so you can close the tab. The view also lists the runs that a command or a schedule started in `reports/runs`.

- **Your choice of papers:** With <span class="ui-action">Let me change the choice of papers</span>, the run waits after `choose`, and you mark the papers to read in full.
- **Stopping:** <span class="ui-action">Stop</span> ends the run once its open model calls have finished, and <span class="ui-action">Go on with this run</span> continues it.

### On a schedule

Any scheduler can start `brief`, as long as it starts in the repository's folder, where `.env.local` is. With `cron`, this line runs it at 7:00 every weekday:

```text
0 7 * * 1-5 cd /path/to/aparture && /path/to/node bin/aparture.mjs brief
```

In the Windows Task Scheduler, set the program to `node`, the arguments to `bin/aparture.mjs brief`, and **Start in** to the repository's folder. A second run on the same day finds the day finished and ends without a call.

## What `validate` checks

- **Papers:** Every selected paper has an entry and a theme, near misses come from the `YES` and `MAYBE` papers, and titles match arXiv's.
- **IDs:** Every arXiv ID and DOI in the text comes from the harvest, your feedback, your profile, or a paper that was read.
- **Quotes:** Every `result.quote` has at least 40 characters and appears in the paper's saved text. Without a saved text, the check gives a warning.
- **Numbers:** Every number in `result.text` appears in the quote. Rounding, percentages, unit prefixes, and spelled-out numbers are accepted.
- **Figures, feedback, and edits:** Every figure is in the paper's list, every entry of `becauseRefs` is in `feedback.jsonl`, and every `anchor` occurs exactly once in its file.

`render` places a figure on the page when the paper has a Creative Commons or public-domain license, and links to it on arXiv otherwise. `record` refuses a briefing that failed its checks.

## Feedback from a page

The page shows its feedback buttons when it is published as a Claude artifact with the `db` capability, and its question box with `sample`. It stores each reaction in the artifact's `feedback` collection. Save that collection as a JSON array of `{ "id", "data" }` entries, and pass the file to `ingest --docs`. The page includes the first 1,500 characters of `profile.md`, so anyone you share it with can read them.

## Next

- [Running as an agent skill](/add-ons/agent-skill): The skill that writes a briefing by itself.
- [arXiv ingestion](/concepts/arxiv-ingestion): How announcements are harvested and counted.
- [Reference: prompts](/reference/prompts): The app's grading and writing instructions.
