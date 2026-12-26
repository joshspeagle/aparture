# Prompts

Aparture stores its LLM prompts in two locations according to how they are used: editable prompt templates live in `prompts/*.md` and reload from disk on every API request without restarting the server, while short schema-repair templates and programmatic prompt builders live in JavaScript modules under `lib/` and `pages/api/`.

## Prompt storage locations

- **Hot-reloadable prompt files** live in `prompts/` as Markdown files. Each API route reads its template from disk on every request, substitutes its template variables, and dispatches the call, making `prompts/*.md` the primary surface for tuning scoring and synthesis behavior.
- **Embedded prompts** are string templates and functions inside `lib/**/*.js` and `pages/api/*.js` routes. Because they live in JavaScript modules, edits to embedded prompts take effect after restarting `npm run dev`.

Template variables inside `prompts/*.md` use double-curly-brace syntax (`{{variable}}`). The sections below list each file's variable names without braces for readability.

## Hot-reloadable prompts (`prompts/*.md`)

The `prompts/` directory contains Markdown template files, each rendered at request time from variables supplied by its calling route.

### `prompts/synthesis.md`

Generates the main daily briefing (executive summary, thematic arguments, and paper cards) via `/api/synthesize` after Stage 4 PDF analysis finishes.

**Variables:** `profile`, `papers`

When applicable, `/api/synthesize` appends the reader's Gate 3 notes (`lib/synthesis/readerNotes.js`) as run-specific editorial instructions alongside a retry hint if the hallucination audit requested a second synthesis pass. Both additions are placed after the cached prompt prefix so Anthropic prompt caching remains valid.

### `prompts/analyze-pdf-quick.md`

Generates a ~300-word per-paper summary for the inline card expansion view via `/api/analyze-pdf-quick` in parallel during briefing preparation. Quick summaries are displayed only to the reader in the UI and are excluded from both synthesis and the hallucination audit.

**Variables:** `title`, `authors`, `arxivId`, `fullReport`, `abstract`, `scoringJustification`

### `prompts/check-briefing.md`

Runs the hallucination audit via `/api/check-briefing` immediately after synthesis to flag any per-paper factual claims that lack support in the source abstracts or full PDF reports.

**Variables:** `briefing`, `papers`

### `prompts/editor-questions.md`

Generates up to two multiple-choice editor's questions after a briefing via `/api/editor-questions` (using `briefingModel` when `editorQuestions` is enabled), asking only when the day's papers expose an ambiguity in the research profile. `lib/editorQuestions/questions.js` retains only questions that end with a question mark, provide two to four short answer options, and cite an arXiv ID from the input set (returning zero questions when none are needed).

**Variables:** `profile`, `feedback`, `papers`, `nearMisses`

### `prompts/suggest-profile.md`

Generates proposed edits to the research profile text and editorial notes (`add`, `revise`, or `retire`) from accumulated reader feedback via `/api/suggest-profile`.

**Variables:** `profile`, `notes`, `feedback`

### `.claude/skills/aparture/podcast/`

Holds the podcast's own text ([what each file does](/add-ons/podcast#tuning-podcast-style)). The agent skill uses the same files, which is why they are in its folder. The prompts below wrap them.

**Variables:** `minWords`, `maxWords`, `maxChapterWords`, `themes`, `papers`, `leadPace`, `label`, `range`, and `notebookOption`, all from `lengths.json` in the same folder, and `notes` in the focus prompt

### `prompts/podcast-common.md`

Opens every prompt for a podcast, for Gemini Notebook and for an episode made by Aparture. It holds the sources and then the shared `format.md`.

**Variables:** `briefing`, `papers`, `profile`, `format`, `notes`

### `prompts/notebooklm-discussion-guide.md` and `notebooklm-guide-check.md`

Write the plan that Gemini Notebook's hosts follow, and then check it against the paper reports, via `/api/generate-notebooklm` and `/api/send-to-notebook`. They wrap `plan.md` and `plan-check.md`.

**Variables:** `task` (the shared text) in both; `date` in the guide; `plan` in the check

### `prompts/podcast-plan.md`, `podcast-script.md`, and `podcast-edit.md`

The three tasks for an episode made by Aparture, one per request to `/api/podcast-script`. They wrap the shared `plan.md`, `script.md`, and `edit.md`, and add the form of the reply. The writer and the producer also get `podcast-sounds.md`, which lists the sounds that the voices know. The finished script is audited with `check-briefing.md` before it is voiced.

**Variables:** `task` (the shared text) in all three; `sounds` and `plan` in the script; `sounds`, `draft`, and `problems` in the edit

### `prompts/rubric-filter.md`

Defines the Stage 2 quick-filter rubric (<span class="verdict is-yes">YES</span>, <span class="verdict is-maybe">MAYBE</span>, and <span class="verdict is-no">NO</span> verdicts, a one-sentence summary, and a one-sentence justification), called for every filter batch via `/api/quick-filter`.

**Variables:** `profile`, `papers`

### `prompts/rubric-scoring.md`

Defines the Stage 3 abstract-scoring rubric (0.0–10.0 composite scale, alignment and quality breakdown, and profile-aware quality calibration), called for every scoring batch via `/api/score-abstracts`.

**Variables:** `profile`, `papers`

### `prompts/rubric-rescoring.md`

Defines the Stage 3.5 post-processing pass, which re-evaluates scored abstracts in comparative batches for cross-batch consistency via `/api/rescore-abstracts` when post-processing is enabled.

**Variables:** `profile`, `papers`

### `prompts/rubric-pdf.md`

Defines the Stage 4 full-PDF analysis rubric (structured technical summary, key findings, methodology, limitations, updated score, and the label and description of the paper's key figure), called for each selected paper via `/api/analyze-pdf`. The route crops the named figure from the PDF automatically.

**Variables:** `profile`, `originalScore`

::: tip Changes take effect immediately
Edits to any file in `prompts/`, or to a text in the podcast's shared folder, take effect on the very next API call that reads that file, without rebuilding or restarting the development server.
:::

### `prompts/daily-grade.md` and `daily-choose.md`

- **Purpose:** Grade every abstract, then rank the best papers and choose the ones to read in full, for `node bin/aparture.mjs choose` ([The headless runner](/add-ons/headless-runner#choosing-papers)). The web application does not use them.
- **Rules:** The rules themselves are in `.claude/skills/aparture/rules/grading.md`, which the agent skill reads too. The code puts its sections "Grades", "Ranking", and "Choosing" in place of `{{rules}}`.
- **Tuning:** Change what a grade means in `grading.md`, and keep commands and file names in its section "With the scripts". The two templates hold only what the models see and what they return.

### The other `prompts/daily-*.md` files

- **Purpose:** `node bin/aparture.mjs brief` uses them for the rest of a daily run ([A daily briefing](/add-ons/headless-runner#a-daily-briefing)). `daily-notes.md` asks for notes on one paper, `daily-briefing.md` for the briefing, `daily-fact-check.md` and `daily-cold-read.md` for the two checks, and `daily-fix.md` for corrections.
- **Rules:** `daily-notes.md` gets the sections "Reading" and "Notes" of the skill's `rules/reading.md`. `daily-briefing.md` and `daily-fix.md` get the sections of `rules/writing.md` from "The page, from top to bottom" to "Style".
- **Your own rules:** Notes under "Selection" in `learned.md` go to the grading, the choice, and the full reads. Notes under "Writing" go to the briefing, its corrections, and the fact check.

### Variable conventions

Template variables are substituted by string replacement using these conventions:

- `notes` in `suggest-profile.md` lists the current editorial notes grouped by scope, each labeled with its identifier so proposals can revise or retire specific notes.
- `profile` contains the exact text of your active research profile, followed by the active scope's editorial notes when present (`lib/profile/editorialNotes.js`). Because it is inserted verbatim, your Markdown headings and bullet structure carry directly into the prompt.
- `papers` in `synthesis.md` is a JSON-serialized array of the final-round papers containing each paper's arXiv ID, title, abstract, score, scoring justification, `readStatus` (`full PDF`, `text only`, or `abstract only`), full PDF report, and an `engagement` object whenever you starred, dismissed, or commented on the paper (excluding quick summaries).
- `papers` in `check-briefing.md` is rendered plain text formatted with one untruncated block per paper (`lib/synthesis/checkCorpus.js`) containing the exact material the synthesis writer saw: title, relevance score, read status, reader engagement, abstract, scoring justification, and full report. A podcast's papers also list their authors, because the hosts name them. `briefing` is a plain-text rendering of the executive summary, theme arguments, and paper cards.
- `papers` in the filter, scoring, and rescoring rubrics is a list of `<paper index="N">` elements. `lib/llm/paperBatch.js` escapes these tags inside titles and abstracts so that a paper's text cannot pose as another entry.
- `feedback` in `suggest-profile.md` is a structured block assembled by `lib/profile/suggestPrompt.js` that groups selected pending feedback events by type, includes an `ANSWERS TO THE EDITOR'S QUESTIONS` section when answers exist, lists Gate 3 notes under `INSTRUCTIONS FOR ONE DAY'S BRIEFING`, and ends with `PREVIOUSLY REJECTED SUGGESTIONS` (listing up to 10 recently declined proposals). Each event starts with a handle such as `[f3]`. Because `resolveSuggestionOutcome` marks as incorporated only the events that an accepted change lists in `evidence`, preserve the evidence instructions in `suggest-profile.md`.
- In `editor-questions.md`, `papers` lists the briefing's paper cards (arXiv ID, title, score, and pitch), `nearMisses` lists the highest-scoring papers that fell below the cutoff, and `feedback` lists the 40 most recent stars, dismissals, comments, and answers, plus every answer from the last 90 days, so the model does not repeat answered questions.
- In `podcast-common.md`, `papers` uses the same plain-text rendering as `check-briefing.md`, so the writer and the auditor of a script read identical material. For Gemini Notebook, your comments on papers are left out, because its hosts could read them aloud. `profile` is your research profile and `notes` holds your podcast editorial notes.

### The cache-boundary marker

The four `rubric-*.md` files contain a single `{{CACHE_BOUNDARY}}` line that divides each template into a stable prefix (the rubric instructions and your research profile) and a variable tail (the current batch of papers). `lib/llm/loadRubricPrompt.js` substitutes the template variables and splits the string at `{{CACHE_BOUNDARY}}` so the Anthropic adapter can attach `cache_control: {type: 'ephemeral'}` exclusively to the stable prefix. The two halves concatenate directly from the model's perspective, while edits above the marker update the cached prefix and edits below it apply per batch.

Always preserve `{{CACHE_BOUNDARY}}` on its own line surrounded by blank lines; removing it causes `loadRubricPrompt` to throw a load error on the next request.

### Route-enforced output schemas {#output-format-lives-in-the-route-not-the-prompt}

Every LLM route except quick summaries and the podcast plan for Gemini Notebook sends a strict JSON Schema with the provider request so structured decoding enforces the output format. Prompts explain what each field means without restating the JSON shape or including example JSON blocks, ensuring that prompt text never conflicts with the route schema in `pages/api/`.

## Embedded prompts (require server restart)

A smaller set of short repair templates and programmatic prompt builders lives directly in JavaScript source files:

| Location                                                                    | What it controls                                                             | When it runs                                                                      |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `lib/podcast/notes.js`                                                      | The podcast editorial notes section                                          | When you have podcast editorial notes                                             |
| `lib/podcast/prompts.js`                                                    | The list of problems that code found, added to the edit prompt               | When a draft or an edit fails its form or length checks                           |
| `lib/podcast/script.js`                                                     | The note that tells the claims check who the two hosts are                   | Before an episode is voiced                                                       |
| `lib/podcast/voiceChapter.js`                                               | The speaking style sent with every turn to Google's speech models            | When an episode is voiced                                                         |
| `lib/synthesis/repair.js`                                                   | Synthesis repair template                                                    | Only when `/api/synthesize` output fails the schema or deterministic checks       |
| `lib/synthesis/readerNotes.js`                                              | The reader's-notes section appended to the synthesis prompt                  | When you entered a general comment at Gate 3 during that run                      |
| `pages/api/check-briefing.js`                                               | Hallucination-check schema-repair template                                   | Only when `/api/check-briefing` output fails schema validation                    |
| `pages/api/suggest-profile.js`                                              | Suggest-profile schema-repair template and the overlap-retry hint            | Only when `/api/suggest-profile` output fails validation                          |
| `pages/api/{quick-filter,score-abstracts,rescore-abstracts,analyze-pdf}.js` | The `# RETRY NOTICE` hint appended to the rubric prompt                      | When the initial response fails the route's validation checks                     |
| `lib/synthesis/audit.js`                                                    | The retry hint for a flagged briefing                                        | When the hallucination audit returns a verdict that triggers a synthesis retry    |
| `lib/profile/suggestPrompt.js`                                              | The `USER GUIDANCE FOR THIS CALL` block and the rejected-suggestions section | When you enter custom guidance in the Suggest dialog or have declined suggestions |

The repair templates and retry hints are tightly coupled to their corresponding route validators.

## What to tune for which quality setting

Use the mapping below to locate the prompt file that governs a specific behavior:

- **Briefing prose, theme framing, or paper pitches:** Edit `prompts/synthesis.md`, which specifies the structure, tone, and sourcing rules for the executive summary, theme arguments, and paper cards.
- **Quick-summary length, ordering, or tone:** Edit `prompts/analyze-pdf-quick.md`, which governs the ~300-word inline expansion summaries.
- **Hallucination audit sensitivity:** Edit `prompts/check-briefing.md`, which defines the boundary between per-paper factual claims (which require source support) and cross-paper editorial synthesis (which is permitted unless it contradicts a source paper), along with the <span class="verdict is-no">YES</span>, <span class="verdict is-maybe">MAYBE</span>, and <span class="verdict is-yes">NO</span> verdict thresholds (`YES` indicates unsupported claims detected; `NO` indicates a clean audit). Keep `"Sourcing discipline"` in `prompts/synthesis.md` synchronized with `prompts/check-briefing.md`, and use `briefingRetryOnYes` and `briefingRetryOnMaybe` in Settings to control automatic retry behavior.
- **Profile suggestion conservatism or weighting:** Edit `prompts/suggest-profile.md`, which specifies how stars, dismissals, comments, and filter overrides are weighed and when to return zero changes on sparse signal.
- **Frequency or specificity of editor's questions:** Edit `prompts/editor-questions.md` (format validation lives in `lib/editorQuestions/questions.js`).
- **Podcasts:** Edit the files in `.claude/skills/aparture/podcast/` ([what each file does](/add-ons/podcast#tuning-podcast-style)).
- **Topical relevance and paper ranking:** Edit your research profile first and use the profile refinement flow, because `prompts/rubric-filter.md`, `rubric-scoring.md`, `rubric-rescoring.md`, and `rubric-pdf.md` define the general 0–10 scale rather than your personal topical interests.

::: warning Editing scoring rubrics is a breaking change
The rubric files define what a score of 7.0 versus 9.0 means across runs. Modifying the rubric text shifts the score distribution of subsequent runs and makes new scores non-comparable with historical briefings (whose `generationMetadata` records the model IDs and profile snapshot). Treat rubric edits as explicit recalibrations.
:::

## See also

- [Briefing anatomy](/concepts/briefing-anatomy): Detailed walkthrough of `prompts/synthesis.md` and the deterministic validation checks.
- [The pipeline](/concepts/pipeline): How each stage invokes its corresponding prompt route.
- [Tuning the pipeline](/using/tuning-the-pipeline): Non-prompt settings including thresholds, batch sizes, concurrency, and review gates.
- [Troubleshooting](/reference/troubleshooting): Diagnosing schema repair and audit retry issues.
