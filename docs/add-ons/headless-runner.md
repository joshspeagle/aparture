# The headless runner

`bin/aparture.mjs` runs the mechanical steps of a briefing from the command line, without the web application. It harvests arXiv, saves full texts, checks a briefing against its sources, and renders a page. It makes no model calls, so you or an agent have to write the grades, reports, and briefing between its steps.

The earlier [agent skill](/add-ons/agent-skill) worked through these commands. The current skill has its own scripts and does not use them.

## Setup

Complete the Node.js and `npm ci` steps in [Install](/getting-started/install). The runner needs the full installation, because it uses `jsdom`, `pdf.js`, and `@napi-rs/canvas`. It needs neither `ACCESS_PASSWORD` nor a provider API key.

- **`ARXIV_CONTACT_EMAIL` (optional):** Set it in the shell, and the runner sends the address to arXiv with each request ([Environment variables](/reference/environment#arxiv-contact-email)).
- **`pdftotext` (optional):** Install Poppler, and `enrich` also extracts text from papers that arXiv offers as a PDF alone.

## Commands

Every command writes JSON to `--out` or to standard output, and its progress to standard error. `render` writes HTML. `node bin/aparture.mjs help` prints this list in the terminal.

| Command    | Flags                                                                                                                                     | What it does                                                                                                                                                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `fetch`    | `--config` or `--categories`, `--days`, `--latest-only`, `--semantics`, `--seen`, `--keep-duplicates`, `--chunks`, `--chunk-dir`, `--out` | Harvests every announcement since the last recorded run, up to 30 days back, and leaves out papers in `seen.json`. `--chunks N` also writes `N` text files of abstracts. |
| `enrich`   | `--in`, `--ids` or `--ids-file`, `--out-dir`, `--figures`, `--with-appendix`, `--spacing-ms`, `--out`                                     | Saves the full text and figure list of the chosen papers, with 15 seconds between requests to arXiv. Without a web version, it saves the PDF.                            |
| `validate` | `--run`, `--state`, `--out`                                                                                                               | Checks `briefing.json` against the run's files, and exits with code 1 when a check fails.                                                                                |
| `render`   | `--run`, `--state`, `--model`, `--standalone`, `--out`                                                                                    | Writes the briefing's page. `--standalone` makes a full HTML document that opens in a browser.                                                                           |
| `record`   | `--run`, `--state`, `--prune-run`                                                                                                         | Adds the harvested papers to `seen.json` for 90 days and archives the briefing. `--prune-run` deletes the harvest, the chunks, and the PDFs.                             |
| `ingest`   | `--docs`, `--state`                                                                                                                       | Adds feedback documents from a published page to `feedback.jsonl`. Running it again adds nothing twice.                                                                  |
| `notes`    | `--state`, `--scope`, `--init`                                                                                                            | Prints the editorial notes in `learned.md`, or creates its three sections.                                                                                               |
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
