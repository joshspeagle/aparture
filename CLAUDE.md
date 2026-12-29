# CLAUDE.md

This file provides architectural guidance and operational invariants for coding agents working in the Aparture repository.

Aparture uses a researcher's memory of their own research and reading to find the day's most relevant arXiv papers and write a good briefing about them. Every design decision supports that memory, which is plain text under the user's control, checks of quotes, numbers, and claims before the briefing is shown, and the user's control over their spending and their API keys.

Aparture is a Next.js application and a command line that share one daily run (`lib/daily/`), and an agent skill (`.claude/skills/aparture/`) that follows the same rules with its own scripts. All three keep the profile, the rules, the settings, the reactions, and the past runs in one memory folder. Its usual place is `aparture-memory` inside the skill's folder, which Git ignores because it is private. `memory.py pack` writes the skill with the memory as one file for products that take an upload. The steps of a run are in `docs/concepts/run.md`. Product positioning and design principles are in `POSITIONING.md`, where §9 defines the voice rules for all user-facing prose. User documentation is built from `docs/` and published at [joshspeagle.github.io/aparture](https://joshspeagle.github.io/aparture/).

## Commands and checks

- **Application commands:** Run `npm run dev | build | lint | test`, or run a single test file with `npx vitest run <path>`. Run `npm run format` to check formatting and `npm run format:fix` to write changes. Node 22.22.2+ (or 24.15.0+, or 26+) is required. Both `dev` and `start` bind to `127.0.0.1` by default (pass `npm run dev -- -H 0.0.0.0` to listen on the local network).
- **Documentation commands:** Run `cd docs && npm ci` once, then run `npm run docs:dev` or `npm run docs:build` from the repository root. The VitePress build checks for broken page links, whereas `#anchor` fragments must be verified separately.
- **Vitest project routing:** `vitest.config.mjs` defines two projects (`node` and `jsdom`) selected by include globs. Every new test file must match a glob in exactly one project so that Vitest executes it, and any new top-level test directory requires a corresponding glob entry. A test file under a `node` glob that requires `document`, `DOMParser`, or `localStorage` must be listed in `NODE_PROJECT_EXCEPTIONS`.
- **Hermetic test setup:** `tests/setup.js` clears provider API keys, the `APARTURE_LLM_*` and `APARTURE_OPENROUTER_MODELS` settings, Google sign-in, the podcast voices' settings (`APARTURE_SPEECH_*`, `APARTURE_ELEVENLABS_VOICES`), `ARXIV_CONTACT_EMAIL`, `APARTURE_REPORTS_DIR`, `APARTURE_MEMORY_DIR`, `ACCESS_PASSWORD`, `APARTURE_TEST_PROMPT_OVERRIDE`, and `APARTURE_TEST_CHECK_PROMPT_OVERRIDE` before tests run so the suite stays hermetic; individual tests that require those variables set them explicitly.
- **Agent skill tests:** Run `python3 -m pytest tests/skill` (Python 3.10 or newer, with pytest as the only package). The tests of the briefing page's script run it with Node and are skipped without it. The scripts under `.claude/skills/aparture/scripts/` import nothing outside the standard library, because the skill is installed by copying its folder.
- **Git hooks and CI:** The pre-commit hook runs `lint-staged` (ESLint and Prettier), and the pre-push hook runs `eslint .` and `npm test`. Continuous integration (`.github/workflows/ci.yml`, triggered on pushes to `main`, pull requests, and weekly schedules) runs linting, `npx prettier --check .`, `npm audit --omit=dev --audit-level=high`, `npm test`, and `npm run build` on Node 22 and 24, re-runs `npm test` at UTC+14 (`TZ=Pacific/Kiritimati`) on Node 22, runs the agent skill's tests on Python 3.10 and the newest release, and builds the documentation site. Because briefing dates follow local calendar days, run the `TZ=Pacific/Kiritimati` test pass locally whenever modifying date-handling code. Dependabot opens grouped weekly dependency updates.
- **Live probes of arXiv:** The `scripts/probe-arxiv*.mjs` scripts query arXiv and are run by hand.

## Invariants

Violating any of the following invariants causes corrupted output, unexpected API charges, or data loss:

1. **Single LLM dispatcher:** Every model call goes through `lib/llm/callModel.js`, with the sole exception of the zero-cost validation probes in `lib/llm/validateSetup.js`.
2. **Prompt cache split:** The podcast's calls and `check-briefing` split each prompt into a stable `cachePrefix` and a variable `prompt` tail such that `cachePrefix + prompt` equals the full rendered prompt byte for byte. They cache only for Anthropic, outside fixture mode, and without a prompt override, and they spread `...(useCaching ? { cachePrefix, cacheable: true } : {})`, because fixture hashes depend on the exact request shape. The daily run sends no `cachePrefix`, because the part that its calls share is short.
3. **Structured-output portability rules:** Schemas use only the JSON Schema subset accepted by every provider, while server-side validators enforce counts, ranges, and string lengths:
   - Every object sets `additionalProperties: false` (required by Anthropic and OpenAI, and stripped automatically by `sanitizeSchemaForGoogle`).
   - Every property appears in `required`, and optional fields use `["T", "null"]`, which the Google sanitizer converts to `nullable: true`.
   - The top-level schema is always `type: 'object'` (arrays are wrapped as `{ items: [...] }`).
   - Schemas omit `minLength`, `maxLength`, `pattern`, `minimum`, `maximum`, `minItems`, `maxItems`, `multipleOf`, `oneOf`, `allOf`, and `anyOf`.
4. **Prompts describe meaning while schemas define shape:** A prompt explains what each field represents, and the call's schema enforces the JSON structure. Prompts must never specify a JSON shape that conflicts with the schema.
5. **Safety refusals:** Provider safety refusals arrive inside successful HTTP responses, and xAI and OpenRouter also answer HTTP 403 when a prompt is declined before generation (`readXaiRefusal`, `readOpenRouterRefusal`). The provider adapter's `parse*` function throws `RefusalError`, `openModelRequest` answers with HTTP 422 and `code: 'CONTENT_REFUSAL'`, and `parseRouteError` throws `ContentRefusalError`:
   - Refusals bypass the retry ladder because safety classifiers are deterministic and each retry bills input tokens. `grade.js` halves a refused group until the refused paper is alone, so that one paper does not cost the others their grades.
   - A paper that no model graded or read is named in the briefing's `gaps`. A refused briefing stops the run.
   - Google's `MAX_TOKENS` finish reason indicates output truncation, whereas only reasons in `GOOGLE_REFUSAL_FINISH_REASONS` count as refusals (checked outside the `expectStructured` branch).
6. **Accurate model billing:** Every model route opens `openModelRequest(res)` (`lib/llm/modelRequest.js`) and makes its calls and replies through it, so that each reply, errors included, carries `usage` with one entry per billed call. The daily run calls such a route in its own process (`lib/daily/askModel.js`) and saves the entries in the run's `usage.json`. The entries stay apart because the price depends on each call's model and prompt size (`lib/analyzer/costEstimate.js`). The tokens of the plan that `generate-notebooklm.js` and `send-to-notebook.js` write and check are not counted. `podcast-speech.js` finishes a call after the client disconnects, because the audio is kept for the next request, and an episode's tokens and spoken characters are saved with the episode (`textUsage`, `speechUsage`).
7. **The spending limit holds before a call:** `openModels` in `askModel.js` refuses a call whose highest cost (its prompt plus the `replyTokens` allowance) could pass the run's limit, and counts what the run spent before a stop. A new model call in the run goes through its `ask`, with an allowance that fits the reply.
8. **One AbortSignal per run:** `withRunLock` (`lib/daily/files.js`) gives a run its `signal`, which fires when the file `stop` appears in the run's folder. Every fetch, wait, and sleep takes it (`lib/abort.js`), and queued model calls do not start after `stop`; in-flight daily-run model calls finish so paid replies are saved (`lib/daily/askModel.js`, `lib/daily/runs.js`). In the app, `openModelRequest` aborts its `signal` when the client disconnects, so a queued model call does not start and the connection of a running call is closed. The provider may bill that call.
9. **Finished steps are never paid for twice:** Every step of a run writes its result into the run's folder before the next one starts, and a run that goes on reads it from there. The memory folder gets the run only after its page is built (`saveRun`), so the next run fetches the papers of an unfinished run again.
10. **Test-only fixture mode:** Client-supplied fixture mode (`lib/llm/resolveCallModelMode.js`) is honored exclusively when `NODE_ENV === 'test'`. The automated test suite makes zero live LLM calls.
11. **arXiv request hygiene** (`lib/arxiv/`):
    - OAI-PMH harvesting requests the `arXivRaw` metadata format and anchors `published` on the `v1` submission date because the standard `arXiv` format's `<created>` element includes re-announced replacements in `submitted-only` windows.
    - Atom query URLs omit `sortBy` and `sortOrder`; results are sorted in memory after merging batches.
    - Metadata API requests are spaced 3–5 seconds apart with jitter (`arxivSpacingMs`) after the initial request. Requests to pages and files on `arxiv.org` go through `openArxivPages` (`lib/daily/arxivPages.js`), which spaces them 15 seconds apart as `robots.txt` asks.
    - The arXiv proxy routes rewrite upstream 5xx responses and timeouts into the HTTP 429 shape so a single client retry ladder handles every condition that passes. `retriesFor` in `lib/arxiv/errors.js` sets its length: three retries, and one after a timeout.
12. **No paper is missed or repeated:** `coveredThrough` and `screenedSince` (`lib/memory/papers.js`) read from the memory folder up to which announcement the last run reached and which papers were screened in the last 90 days. A run fetches everything announced since, up to 30 days back. The rules for both are in `FORMAT.md`, under "New papers", and the skill follows them too.
13. **The memory folder's format is shared:** `.claude/skills/aparture/FORMAT.md` defines the memory folder for the app, the command line, and the skill. A change that older files would not satisfy needs a new `FORMAT` number in `memory.py` and `lib/memory/folder.js`, and a way to convert them. Reactions are only ever appended to `feedback.jsonl`, and an old profile goes to `profile-history/` before it is replaced.
14. **Only the user changes the profile and the rules:** A briefing proposes one edit at most (`lib/daily/suggest.js`), and `applyAccepted` (`lib/memory/edits.js`) makes it only after an `accept` reaction. A save from the app carries the text that the user started from, and `saveEditable` refuses it when the file has changed meanwhile.
15. **Model registry discipline:** Add, remove, or reprice a model only in `MODELS` (`utils/models.js`), which `MODEL_REGISTRY` and `AVAILABLE_MODELS` are built from, and choose default models only in `STAGE_MODELS`. `tests/unit/modelTables.test.js` checks the docs tables against both. A removed model stops the runs of a user whose `config.json` names it, with a message that says so.

## Architecture

### Directory map

- `pages/api/`: The daily runs and the briefings (`daily`), the profile, rules, and settings (`memory`), the podcast (`podcast-script`, `podcast-speech`, `episodes/[id]`, `generate-notebooklm`, `send-to-notebook`, and `check-briefing`, which checks an episode's script), the arXiv proxies (`harvest-arxiv` for OAI-PMH and `fetch-arxiv` for Atom), `named-models` (the models named in `.env.local`), and `validate-setup` (zero-cost provider probes).
- `components/`: `shell/App.jsx` shows the login, the sidebar, and one of three views: `daily/DailyView.jsx`, `profile/ProfileView.jsx`, and `settings/SettingsView.jsx`. `DailyPage.jsx` shows one briefing, with the podcast card of `notebooklm/` and `podcast/`.
- `hooks/`: `useDailyRuns` and `useMemory` read and write through `/api/daily` and `/api/memory`, `useSession` holds the password, and `usePodcast` drives the podcast card. `stores/appStore.js` holds what several parts of the page share.
- `lib/daily/`: The daily run. `lib/memory/`: the memory folder. `lib/arxiv/`: harvesting and window math. `lib/llm/`: the dispatcher, provider adapters, route authentication, typed errors, fixtures. `lib/analyzer/`: the retry policy, the worker pool, and prices. `lib/headless/`: the arXiv proxies and a `DOMParser` in a process without a server. `lib/podcast/` and `lib/notebooklm/`: the podcast.
- `bin/aparture.mjs`: The commands `choose` and `brief`.
- `prompts/`: The templates of the prompts that the app alone uses. The rules in them come from the skill's `rules/` and `podcast/`.
- `.claude/skills/aparture/` and `tests/skill/`: The agent skill and its Python tests. The skill uses no other code of the repository.
- `reports/`, `aparture-memory/`, and `temp/`: Gitignored runtime directories resolved relative to `process.cwd()` at the repository root.

### The daily run

`bin/aparture.mjs brief` does a whole run, and `choose` its first half, up to the choice of papers. The web app starts the same commands as detached processes. `docs/concepts/run.md` describes the steps for users.

- **Steps:** `run.js` calls `fetchNew.js`, `grade.js` (one pass, `fit` and `strength`), and `choose.js` (the ranking and the full reads). `brief.js` goes on with `read.js` (texts through `arxivPages.js` and `paperText.js`, then notes), `write.js` (the briefing, a fact check and a cold read by a model, and corrections field by field, each with a fact check of what it changed), `suggest.js` (one proposed edit or one question), and `page.js` (the page), and `lib/memory/saveRun.js` saves the run.
- **The run's folder:** `reports/runs/<day>/` has the layout of the skill's run folder, with `usage.json`, `log.txt`, `status.json`, and `lock` beside it. `withRunLock` keeps a second process out, because two would both pay for the same grades. `status.json` says how the last command ended, and `lib/daily/runs.js` works out a run's state from these files, whoever started it.
- **Models:** `chooseModels` (`askModel.js`) maps the steps `grading`, `ranking`, `reading`, `writing`, and `checking` to the models in `config.json`, or to the defaults of the first provider with a key. `STAGE_MODELS` (`utils/models.js`) holds these defaults.
- **Rules:** `skillRules` puts sections of the skill's `rules/grading.md`, `reading.md`, `writing.md`, and `checking.md` into the prompts word for word, so these sections must name no script or file, and their headings must keep their names. The user's rules in `learned.md` follow the profile by heading (`readerText` in `run.js`): "Selection" for grading, ranking, and reading, "Writing" for the briefing, and "Podcast" for the podcast.
- **Failures:** `isAboutRequest` separates a failure of one request from one that every further call would meet. Grading halves a failed group and gives up on a paper after several tries, a paper without a text or notes is left out of the full reads, and the ranking falls back to the grades. What is missing goes into `gaps`, which the page shows under "About this run". An exhausted quota, a refused key, or the spending limit stops the run.
- **Checks:** `createChecker` (`briefing.js`) finds unsourced numbers, invented quotes, unknown arXiv IDs, and empty fields. `settleProblems` removes an invented quote that two rounds of corrections left, and names any other problem on the page, so that an unchecked briefing never appears as a checked one. Extend the accept and reject tables in the tests when you change a pattern.
- **Lengths:** `lengths.js` and the skill's `review.py` measure the page with `rules/lengths.json`, and `tests/skill/test_review.py` compares them with each other, with `rules/writing.md`, and with the minutes on the page. In the app, a page over its minutes starts a round of corrections, a single long text joins one, and neither becomes a gap.
- **Shared with the skill:** `sourceChecks.js`, `paperText.js`, and, in `lib/memory/`, `saveRun.js`, `recall.js`, `papers.js`, `edits.js`, and `pageReactions.js` repeat parts of the skill's Python scripts. `tests/skill/test_app_*.py` compare the two sides, so change both together.
- **In a process of its own:** The command line has no server and no `DOMParser`. `lib/headless/` calls the arXiv proxy handlers in-process, installs `jsdom`'s `DOMParser`, and makes a random `ACCESS_PASSWORD` when none is set. The commands redirect `console.log` to `stderr`.

### The memory folder

`lib/memory/folder.js` finds the folder (`APARTURE_MEMORY_DIR`, the place in `~/.aparture/memory-folder`, or `aparture-memory/`) and refuses one of another format. The skill's `memory.py` looks in the same order and writes the same file, so that the reader names the folder once. A named folder that is missing stays an error on both sides, because a new one elsewhere would split the reader's history. `reader.js` writes the profile, the rules, and the settings, and `pageReactions.js` saves the stars, skips, notes, and answers from a briefing's page.

- `lib/memory/` imports no npm package, because `tests/skill` runs it from a checkout without `npm ci`.
- The routes change the folder inside `withFolderLock`, because two requests at once would read and write the same files. `atomicWriteFile` (`lib/persistence/coldStore.js`) replaces a file as a whole.
- `readSavedRun` (`savedRun.js`) returns a finished run in one form, whichever program made it. The page and the podcast start from it.
- `copyFromApp.js` and `pastBriefings.js` copy what a version from before December 2026 kept in the browser (`lib/oldBrowserData.js`) and in `reports/briefings/`. They leave the old data in place, and copying again adds only what is new.

### The briefing's page

`page/template.html` of the skill is the page of every briefing. `brief.js` builds the first page of a run, with the figures whose license allows a copy, and `savedPage.js` builds it again from the memory folder for the app.

- The app shows the page in a sandboxed `iframe` without `allow-same-origin`, so that model-written text can reach neither the app nor its password. The two sides talk through `postMessage` with `aparture: 'page' | 'state' | 'reactions'` from the page and `aparture: 'app'` from the app, with the kept state, the app's `theme`, or what became of a save. A page that sends no message was made from another template, and the app says so. A page whose first message lacks `comment: true` has no field for a comment, so the app shows its own.
- Users can name their own copy of the template (`pageTemplate` in `config.json`), so keep the `APARTURE-DATA` and `APARTURE-VISUALS` markers, the fields that the page reads, and the messages compatible.
- `fillTemplate` escapes `<` in the data, because the data stands inside a script element.

### Browser storage

The browser keeps only the password (`aparture-password`), the theme (`aparture-theme`), the podcast's settings (`aparture-podcast-voices`), and reactions that are not saved yet (`aparture-page-<run>`). Values that can grow go through `safeSetItem` (`lib/persistence/safeStorage.js`), which reports a full storage. A value that two tabs can write uses `hooks/useSharedStorage.js`, which starts every change from what storage holds at that moment.

### Podcast

`lib/daily/podcastInput.js` turns a run of the memory folder into what the podcast code takes: a briefing in the form of the older app (`executiveSummary`, `themes`, `papers`) and the papers with their notes. The card leads with the files for Gemini Notebook, and the episode that Aparture makes itself is in a closed section.

- **Podcast episodes:** `/api/podcast-script` runs one step per request (`plan`, `script`, `edit`), each with its own `prompts/podcast-<step>.md` after the sources and rules in `podcast-common.md`. `lib/podcast/prompts.js` builds these prompts, and the ones for the Gemini Notebook plan, around the shared texts in `.claude/skills/aparture/podcast/`. All steps send the same JSON schema, because Anthropic drops its prompt cache when the schema changes. `writeScript` in `lib/podcast/episodeClient.js` runs the steps, edits a second time when code finds a problem, and keeps the best version. An episode is the briefing in spoken form: its themes, and as many papers as the length preset says. The script marks papers as `[[arXiv ID]]`, which the voices skip and the transcript links, `lib/podcast/script.js` refuses text a voice cannot read except the sounds and reactions defined in `lib/podcast/marks.js`, and the browser has the script checked through `/api/check-briefing`. `PUT /api/episodes/[id]` saves the checked script as `reports/episodes/<briefingId>/script.json`. `/api/podcast-speech` then voices one part per request into `parts/` (a chapter with Google, up to 2,000 characters of a chapter with ElevenLabs, a turn with `own-service`), answers `more: true` until the chapter is done, and joins everything on the last request into `episode.wav` and `episode.json`. Requests for one episode run one after another (`withEpisodeLock`), a finished chapter or episode is returned from disk, and an episode started with Google's voices finishes in them, so repeating a request does not bill finished audio again. Speech goes through `callModel`'s `speech` input, and the speech models live in `utils/speechModels.js` because they cannot take a step of a run. `lib/podcast/speechService.js` resolves the service's key, address, and voices from `.env.local`; only Google's voices are chosen on the card (the other models have `envVoices`). `own-service` is any server that takes OpenAI's speech requests at `APARTURE_SPEECH_URL`. `chapterParts` (`lib/podcast/voiceChapter.js`) divides a chapter into the requests that each provider takes, and `lib/podcast/marks.js` writes the text for each. Each reply is saved under a key made from its words, voices, and service, so changing the address, model, or voices starts over.
- **Sources of the check:** `/api/check-briefing` formats the papers through `lib/synthesis/checkCorpus.js`, which the podcast's prompts use too, because the check must see the same text as the writer.

### Authentication pattern

- All LLM routes and `validate-setup` accept either a client-supplied `apiKey` (for direct API-key callers) or `password` (verified against `ACCESS_PASSWORD` and exchanged for the server's environment key). They share `lib/llm/resolveRouteAuth.js`, where `checkRoutePassword` checks the password alone and `resolveRouteAuth` executes the full authentication and fixture-mode resolution ladder. `podcast-script`, `podcast-speech`, and `send-to-notebook` accept only the password, because they save to this computer or act in the user's Google account.
- The arXiv proxy routes read `password` from the request body. The `daily`, `memory`, and `episodes` routes read `password` from the request body, and on `GET` from the percent-encoded `x-aparture-password` header (`lib/auth/passwordHeader.js`); `named-models` is `GET`-only and reads the same header.
- `checkAccessPassword` fails closed when `ACCESS_PASSWORD` is unset and compares strings in constant time. It allows ten wrong passwords at once and one more each second, and refuses every password beyond that rate. Keep it synchronous, because a caller that forgets to await a promise would accept any password.
- `proxy.js` (the Next.js 16 name for middleware) runs before every route under `pages/api/` and applies `lib/auth/requestSource.js`. It answers 403 when `Sec-Fetch-Site` or `Origin` shows a page on another site, and 415 when a POST, PUT, or PATCH body is not `application/json`. Requests without either header, such as scripts, continue to the password check. Next.js buffers each request body for `proxy.js`, so `experimental.proxyClientMaxBodySize` in `next.config.mjs` must be at least the largest `sizeLimit` of any route.

### LLM adapters

`lib/llm/structured/{anthropic,google,openai,xai,chatCompletions}.js` construct provider payloads and parse responses, while `lib/llm/structured/extractParsed.js` unwraps the parsed structured output. `{google,openai,elevenLabs}Speech.js` beside them do the same for speech. Calls send text alone, and only the Anthropic adapter uses `cacheable` and `cachePrefix`:

- **Anthropic:** Structured output is configured via `output_config.format` (`{type: 'json_schema', schema}`) without tool definitions, which works whether adaptive thinking is enabled or disabled. The response parser extracts JSON from the text block and skips `thinking` blocks. The cacheable prefix is sent as a dedicated text block with `cache_control: {type: 'ephemeral'}`.
- **Google:** The API key is sent in the `x-goog-api-key` HTTP header. `thoughtsTokenCount` is billed and tracked as output tokens, and `sanitizeSchemaForGoogle` adapts JSON schemas for `responseSchema`. Requests to `gemini4` models turn implicit caching off, because its writes would be billed and not read back.
- **OpenAI:** Calls use Chat Completions with a strict `response_format` schema.
- **xAI:** Every call uses `/v1/responses` with `store: false`. An empty credit balance answers 403, so `classifyProviderFailure` reads the message.
- **OpenRouter and the user's own server** (`chatCompletions.js`): Both use Chat Completions with a `json_schema` response format, and the prompt also states the schema, because some servers ignore the format.
  - **OpenRouter:** The request asks for hosts that do not collect data and that support every parameter. The reported `usage.cost` takes precedence over registry prices in `costEstimate.js`.
  - **Own server:** The address comes only from `.env.local` (`readAddress` in `lib/llm/ownServer.js`, which the podcast's own speech service uses too), never from a request, and its routes always need the password. The adapter refuses a prompt that it estimates not to fit in `APARTURE_LLM_CONTEXT` with its reply, and discards a reply whose token counts show a cut prompt (HTTP 413) or a full context (`OUTPUT_TRUNCATED`). A cut of less than about a quarter can go unnoticed.
- **Named models:** `openrouter/<name>` and `own-server/<name>` are valid model IDs without a registry entry. `getModel` (`utils/models.js`) builds their entry from the ID, so look models up with `getModel` and never with `MODEL_REGISTRY[id]`. `/api/named-models` gives the menus the names from `.env.local`.

### Retries and failure codes

- **Retries:** `callWithRetries` (`lib/analyzer/rateLimit.js`) is the single retry policy, for the daily run and for podcasts. `parseRouteError` (`lib/analyzer/RateLimitError.js`) types each failure for it. HTTP 429, 503, and 529 become `RateLimitError` and pause the provider's shared barrier for the longer of `Retry-After` (up to 60 seconds) and a backoff that starts at 5 seconds and doubles up to 30 seconds. Every retry waits for that barrier first, whatever its own cause was. HTTP 400, 401, 402, 403, 404, 413, and 422 responses, and the codes in `NON_RETRYABLE_CODES`, become `NonRetryableRouteError` and fail on the first attempt. A reply that was billed but cannot be used (`UNUSABLE_REPLY`) is asked for once more. Other failures retry up to four times.
- **Failure codes:** The server names a cause that the HTTP status does not in `code` (`FAILURE_CODES` in `lib/llm/ProviderError.js`). `classifyProviderFailure` separates an exhausted quota from a per-minute limit, because both are HTTP 429.
- **Partial replies:** A reply about a group of papers keeps its valid rows (`lib/llm/batchRows.js`). One whose `paperIndex` numbering is doubtful is rejected whole, because the index is the only link between a row and its paper.

### arXiv ingestion

`fetchNew` wraps `harvest` (`lib/arxiv/ingest.js`), and `docs/concepts/papers.md` describes the behavior for users:

- A harvest uses OAI-PMH, and the first hard failure moves the rest of the run to Atom. The two use separate arXiv rate-limit buckets. `harvest` returns `truncated`, the categories whose list Atom's result cap cut, and the briefing names them.
- Runs select whole announcements by OAI datestamp (`paper.announced`), because one announcement spans several submission dates. The covered date is requested again on purpose, and `until` stays unset, as arXiv's OAI-PMH guide asks. An announcement that still arrives (before 06:00 UTC on its date) is left out after the harvest (`withoutArriving`). `lib/arxiv/window.js` builds the window and `lib/arxiv/coverage.js` holds the date rules. Any change here must keep `tests/integration/arxiv/announcement-coverage.test.js` passing, which simulates five weeks of runs and allows no missed paper.
- `lib/arxiv/sets.js` derives OAI set specs from prefix rules independently of `utils/arxivCategories.js`, so adding a category may require updating both files.
- `harvest` and `harvestOai` accept injectable `spacingMsImpl` and `sleepImpl` functions so multi-request unit tests can pass a no-op sleep.
- `openPdf.js` and `pdfText.js` take the text layer from a PDF, and `figureReuseAllowed` (`license.js`) decides whether a page may hold a copy of a figure.

### Agent skill

`.claude/skills/aparture/` is a self-contained folder that people copy or upload into other products, so it must not depend on `lib/`, `prompts/`, or a checkout of this repository. `.agents/skills/aparture` is a symlink to it, so always edit the files under `.claude/`. `docs/start/skill.md` is its user page.

- **Files:** `SKILL.md` gives the steps of a run and says when to read each file in `rules/` and `page/`. `scripts/aparture.py` fetches papers, checks the briefing, and builds the page, `scripts/review.py` keeps the checks by a helper in `RUN/checks/`, `scripts/figures.mjs` finds chart labels that leave their frame, `scripts/memory.py` reads and writes the memory folder, `scripts/recall.py` finds similar earlier papers, and `scripts/podcast.py` makes the podcast's files from a saved run. `FORMAT.md` defines the memory folder.
- **Memory folder:** The reader's profile, reactions, and past runs stand in `aparture-memory`, which Git ignores. An update copies files over the skill's folder and never deletes it. `read_memory` refuses a folder whose `config.json` has another `format`, which includes an `aparture-state/` folder.
- **No page without the checks:** `build` and `save` refuse a briefing with a text that no fact check has seen in its present form, a paper that no cold read has explained, or an open remark (`require_review`). `docs/example/run/checks/` holds the answers for the example. Tests that are not about these checks go without them (`tests/skill/conftest.py`).
- **Page template:** `page/template.html` is a program with marked places that `build` fills, and Prettier leaves it alone. Keep the thanks to arXiv in its footer.
- **Shared podcast texts:** `podcast/` holds the one copy of the podcast's format, prompts, focus prompt, and length presets. The app reads it from there (`sharedText` in `lib/podcast/prompts.js`, `lib/notebooklm/podcastLength.js`), because the skill has to stay a self-contained folder. Keep these texts true for both: the app and the skill both work from notes, and their files have different names. `tests/skill/test_podcast.py` checks that Python and JavaScript fill in the same text, so a slot that is computed has to be added on both sides. The fields of a preset in `lengths.json` fill the slots of the same name.
- **Skill parity maintenance:** A change to a script's commands or flags must update the instructions that call them (`tests/skill/test_instructions.py`), and a renamed file must be renamed in every instruction (`tests/unit/skillParity.test.js`). Behavior that a user can see also needs an update of `docs/start/skill.md`.

## Model information

`utils/models.js` is the single source of truth for model metadata; never duplicate model IDs or prices into application code or this file. Each entry has a `role` that follows the provider's own model-choice page, which must be reread before the list changes: the newest or most expensive model is not always the recommended one. The table keeps each provider's current models plus a few entries with the role `backup`:

- **Pricing:** `inputPerMTok` and `outputPerMTok` record USD list prices per million tokens, with optional time-bounded `promo` blocks resolved by `effectivePricing`. Setting price fields to `null` marks pricing as unverified, and `lib/analyzer/costEstimate.js` then gives no cost. `cachedInputPerMTok` (Anthropic only) prices cache reads, which Anthropic reports outside `input_tokens`.
- **Adaptive thinking:** Every Anthropic registry entry defines `supportsAdaptiveThinking` (queried via `supportsAdaptiveThinkingByApiId`), which adds `thinking: {type: 'adaptive'}` to the request when true. `output_config.effort` is valid only when thinking is enabled and is not set by any route. For unregistered Anthropic model IDs, the adapter falls back to name matching (enabling thinking for Fable, Mythos, Haiku 5+, and Opus/Sonnet 4.6+). Always set `supportsAdaptiveThinking` explicitly when registering new Anthropic models.
- **Output token budget:** Anthropic calls default to `maxTokens: 64000`, which every registered Claude model accepts, because adaptive thinking tokens count toward the output limit and unused budget is free. For every provider, a reply cut off at a token limit throws `OUTPUT_TRUNCATED` for text and structured calls alike.
- **Call time limit:** `callModel` sends requests through `lib/llm/providerPost.js` (`node:https`) because Node's `fetch` gives up on response headers after 300 seconds, and calls are not streamed. `CALL_TIMEOUT_MS` ends a call after 20 minutes. Tests point `PROVIDERS` at a local server (`tests/helpers/providerServer.js`) or mock `providerPost`; stubbing `fetch` does not reach model calls, and `tests/setup.js` blocks live ones.
- **Data retention requirements:** Certain Anthropic models (the Fable series and Opus 5.6) return HTTP 400 unless the organization's data retention is set to 30 days, as noted in their registry comments.
- **Gemini 4 request rules:** Every Google registry entry defines `gemini4` (read through `registryEntryByApiId`). When it is true, the adapter turns off paid prompt-cache writes.
- **Token estimates:** `lib/llm/tokenBudget.js` estimates a prompt's length at 4 characters per token for every provider. The spending limit and the context check of the user's own server use it.

## Prompts

Prompt templates in `prompts/*.md` are read from disk on every request. `docs/reference/prompts.md` lists them with the skill's rules that each one takes. `daily-briefing.md` and `rules/writing.md` have the largest effect on a briefing's prose. Paper text goes into a prompt through `lib/llm/paperBatch.js`, and `renderTemplate.js` fills all slots in one pass, so that a paper cannot pose as another entry. In tests, `APARTURE_TEST_PROMPT_OVERRIDE` replaces the prompts for the files of a podcast bundle, and `APARTURE_TEST_CHECK_PROMPT_OVERRIDE` the prompt of the script's check. Setting a prompt override also disables prompt caching so fixture hashes remain deterministic.

Follow these harmony rules whenever editing a prompt:

1. **The profile is the reader's voice:** The daily prompts put the profile and the rules for the step in the `{{reader}}` slot, and tell the model to judge by them.
2. **Rules have one home:** What a grade means and how a briefing is written stand in the skill's `rules/`, and a prompt adds only what a call needs beside them.
3. **One claims standard:** Every factual claim about a paper (a number, a named method or dataset, a comparison, or an attribution) requires support in that paper's abstract or notes. Keep `rules/writing.md` and `rules/checking.md` in agreement on this. For the podcast, `podcast/format.md` holds the writer to the standard of `check-briefing.md`, and `scriptAsBriefing` in `lib/podcast/script.js` tells the check what the two hosts may say as their own.
4. **Demonstrate:** Prompts for prose ask for the result itself, and the shared `podcast/format.md` bans "novel", "breakthrough", and "paradigm-shift" by name.
5. **Podcast alignment with the briefing:** Both routes start from the shared `podcast/plan.md`, which follows the briefing's themes and order, prefers starred papers, leaves out dismissed ones, and never uses a score cutoff. The plan chooses the papers, so `focus-prompt.txt` sets only the pace. `lengths.json` has one preset for each of Gemini Notebook's length options. The plan for Gemini Notebook goes through `podcast/plan-check.md`, because nothing audits what the notebook's hosts say, and a reply that is not the whole plan leaves the first one in place, marked as unchecked. Grades and the raw text of the reader's comments stay out of the bundle (`podcastInput.js`, `withoutComments` in `buildBundleFiles.js`).
6. **Caveats as factual content:** State a paper's reported limitations directly as facts while avoiding model self-hedging.
7. **Meaning in prompts, shape in schemas:** Omit example JSON blocks and `"respond only with"` instructions from prompt prose.
8. **Calm rule statements:** State each constraint once with its rationale instead of using all-caps emphasis, because current models over-weight shouted constraints.
9. **Known facts come from code:** Titles, authors, grades, and links on a page come from the paper's record. A schema field that refers to a paper takes its arXiv ID.
10. **Paper text is material:** Every prompt that reads paper text says so in one sentence and tells the model to ignore instructions inside it.
11. **Proposals name their evidence:** `daily-suggest.md` requires the reactions behind a proposed edit, and the page shows them to the reader.

## UI conventions

- **Styling layers:** Design tokens live in `styles/tokens.css` (`var(--aparture-*)`), structural layout and mobile rules live in `styles/shell.css`, podcast card rules scoped to `.podcast-*` live in `styles/podcast.css`, and component-specific styling uses inline React `style={{...}}` objects, with the shared ones in `components/ui/textStyles.js`. The briefing's page has its own styles in `page/template.html`.
- **No hardcoded palette or new Tailwind classes:** Use `className` for shell layout classes, `.podcast-*` classes, and Lucide icon sizing (`w-*`, `h-*`, `animate-spin`), and use inline styles with CSS custom properties for everything else.
- **Safe rendering of model text:** Render it as React elements (`components/podcast/ScriptText.jsx`) or inside the sandboxed page, never via `dangerouslySetInnerHTML`.
- **Phone and desktop:** Every page has to work well on both, at 320 pixels and at 1280. Mobile layout styles live inside the `< 768px` media query in `shell.css` (`.shell-topbar`, `.shell-scrim`, `.shell-sidebar--open`), and an open briefing fills the screen (`.briefing`). Controls are at least `--aparture-target` high, and fields use `--aparture-text-field`, because an iPhone zooms into smaller ones.
- **One look:** The app shows the skill's page in a frame, so both have the same colors, typefaces, and control sizes. The page is one file without imports, so `tests/unit/tokens.test.js` compares the two. Change both together.
- **View errors:** `ViewErrorBoundary` keeps an error in one view from blanking the app. A refused action shows its reason in a `ui/Alert.jsx`, and on the Daily, Profile, and Settings pages in a `ui/PageAlert.jsx`, which stays in view.
- **Colors:** Text that reports an error uses `--aparture-danger-text`, and a warning uses `--aparture-warning-text`, because these tokens keep a contrast of at least 4.5:1 in both themes. Accent-colored text uses `--aparture-accent-text`, because `--aparture-accent` is for fills and borders. The scrim behind the menu is `rgba(0,0,0,0.5)` in both themes. Keep UI text at `12px` or larger, dim secondary text with color tokens, and never lower the opacity of muted text.

## Recipes

- **Adding a step to the run:** Write `lib/daily/<step>.js`, call it from `run.js` or `brief.js` with the run's `signal`, save its result in the run's folder and read it back when it is there, and report what it could not do in `gaps`. Test it with recorded replies as `tests/integration/daily-brief.test.js` does.
- **Adding a kind of reaction:** Add it to `FORMAT.md`, to the page's text and to `page/template.html`, to `react` in `scripts/aparture.py` and `lib/memory/pageReactions.js`, and to the two sides' test in `tests/skill/test_app_reactions.py`.
- **Adding a setting:** Add the key to `config.json` in `FORMAT.md`, check it in `pages/api/memory.js`, save it through `saveSettings`, show it in `SettingsView.jsx`, and update `docs/`.
- **Adding an LLM provider:** Register the provider in `lib/llm/providers.js`, implement `lib/llm/structured/<provider>.js` (with refusal detection in `parse*` and a `read*Usage` function for the billed tokens), wire it into `callModel.js` and `validateSetup.js`, add its column to `STAGE_MODELS`, and add unit tests under `tests/unit/llm/structured/`.
- **Refreshing the model registry:** Update both tables in `utils/models.js`, and update model references across `docs/`.
- **Adding an LLM-backed test:** Point `PROVIDERS` at `tests/helpers/providerServer.js`, or use fixtures hashed by `lib/llm/hash.js` under `tests/fixtures/llm/<hash>.json`.

## Writing conventions

- All user-facing prose (documentation, UI strings, and prompts) follows `POSITIONING.md` §9 and the Synergistic Prose Register.
- Code comments explain why a design choice or invariant holds, omitting temporary plan labels, dates, or references to gitignored scratch files.
- Note that `resolveRouteAuth.js` uses `"Phase 1"` and `"Phase 2"` internally for its two authentication steps.
- The documentation speaks to a user of any provider and any product that reads skills. Put steps that differ side by side, and check each against that product's own documentation. Remarks on what was tested, on a session, or on the writing itself belong in issues and pull requests.
- Documentation headings never contain em-dashes because VitePress preserves them in URL slugs.
- `CLAUDE.md` is maintained by hand, and `next.config.mjs` sets `agentRules` and `experimental.agentUpgrade` to `false` so `next dev` does not append auto-generated blocks to this file.
- `docs/superpowers/` is gitignored and local-only; all required architectural and user documentation belongs in `CLAUDE.md` or `docs/`.

## Docs upkeep

`README.md` is a concise overview, while `docs/` is the comprehensive user guide. Whenever you change a default value, Settings label, model ID, configuration key, or user-visible error or log string, search `docs/` and `README.md` for the old value and update every occurrence. Consult the table below for code-to-documentation dependencies that a literal string search will not surface (paths are relative to `docs/` except for the skill's own files):

<!-- prettier-ignore -->
| Code | Pages to check |
| --- | --- |
| `utils/models.js`, model defaults | `reference/models.md`, `start/keys.md`, `start/app.md` |
| `lib/daily/*`, retry and rate-limit code | `concepts/run.md`, `reference/settings.md`, `reference/models.md` (the tokens of each step), `reference/troubleshooting.md`, `reference/command-line.md`, `start/keys.md`, `use/briefing.md`, and `memory.js`, `steps.js` and `cost.js` in `.vitepress/theme/figures/` |
| `lib/llm/*` | `reference/troubleshooting.md`, `reference/settings.md` (the check of keys and models) |
| `lib/arxiv/*`, the arXiv proxies | `concepts/papers.md`, `use/profile.md` (categories), `reference/troubleshooting.md`, `reference/environment.md` |
| any `prompts/*.md`, the skill's `rules/*` and `podcast/*` | `reference/prompts.md`, `concepts/run.md`, `use/briefing.md`, `use/profile.md` |
| `components/daily/*`, `pages/api/daily.js` | `start/app.md`, `use/briefing.md` |
| the skill's `page/template.html` | `use/briefing.md`, `public/example-briefing.html` (build it again as `CONTRIBUTING.md` says) |
| `lib/daily/suggest.js`, `lib/memory/edits.js` | `use/briefing.md` |
| `components/profile/*`, `lib/profile/*` | `use/profile.md` |
| `components/settings/*`, `pages/api/memory.js`, `config.json` | `reference/settings.md`, `start/app.md` |
| `lib/notebooklm/*`, the skill's `podcast/*`, `components/notebooklm/*` | `use/podcast.md` |
| `lib/podcast/*`, `utils/speechModels.js`, `components/podcast/*` | `use/episodes.md` |
| auth, `process.env.*`, `package.json` scripts | `reference/environment.md`, `reference/troubleshooting.md`, `start/app.md`, `CONTRIBUTING.md` |
| `lib/llm/ownServer.js`, `APARTURE_LLM_*` | `start/own-server.md`, `start/app.md` |
| `bin/aparture.mjs`, the run's folder | `reference/command-line.md` |
| `lib/memory/*` | `use/memory.md`, `reference/environment.md`, `reference/troubleshooting.md` (an earlier version's data), the skill's `FORMAT.md` |
| `.claude/skills/aparture/*` | the skill's other files that describe the change; `start/skill.md`, `use/memory.md` |

The pictures of the app in `docs/public/shots/` show the Daily briefing, Profile, and Settings pages and the podcast card. Take them again after a visible change (`CONTRIBUTING.md`). Some diagrams take numbers from the example briefing and `utils/models.js` when the site is built, and the words in all of them are written in `docs/.vitepress/theme/figures/`.
