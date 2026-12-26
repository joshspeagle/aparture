# Model selection

Every LLM stage in Aparture reads from an independent model slot, allowing you to match model capability and token pricing to the specific workload of each stage.

## The model slots

Aparture provides six pipeline model slots plus one slot for the optional podcast add-on. Every slot ships with an all-Google default and can be reassigned between runs without restarting the server. Five pipeline slots appear directly in the Settings panel, `postProcessingModel` (**Review Model**) appears when **Enable Post-Processing** is checked, and `notebookLMModel` is selected on the Podcast card inside the briefing view:

| Slot                  | What it drives                                                                                                                                              | Default         |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `filterModel`         | Stage 2 quick filter (<span class="verdict is-yes">YES</span> / <span class="verdict is-maybe">MAYBE</span> / <span class="verdict is-no">NO</span> triage) | `gemini-helium` |
| `scoringModel`        | Stage 3 abstract scoring (0–10 score + justification)                                                                                                       | `gemini-helium` |
| `postProcessingModel` | Stage 3.5 comparative re-scoring (optional)                                                                                                                 | `gemini-helium` |
| `pdfModel`            | Stage 4 full-text PDF analysis                                                                                                                              | `gemini-helium` |
| `briefingModel`       | Stage 5 synthesis, hallucination audit, editor questions, and profile refinement                                                                            | `gemini-helium` |
| `quickSummaryModel`   | Per-paper ~300-word summary compression (text-only), executed immediately before synthesis                                                                  | `gemini-helium` |
| `notebookLMModel`     | Podcast episode scripts and the Gemini Notebook discussion guide                                                                                            | `gemini-helium` |

Because `quickSummaryModel` compresses the text of each Stage 4 report rather than reading raw PDF bytes, a small model such as `claude-haiku-5.5` or `gpt-6-luna` is also well suited for that slot. If you run exclusively on Anthropic, OpenAI, xAI, or OpenRouter without a Google API key, set every slot to that provider's model from the [stage table](#models-by-stage-and-provider) below (a missing key on `quickSummaryModel` omits the inline quick-summary expansions without halting synthesis). For details on how `scoringModel` evaluates abstracts, see [Stage 3 scoring](/concepts/pipeline#stage-3-score-abstracts).

## Current lineup

The model table in `utils/models.js` holds the current models of each provider, and a few backups, with their price in US dollars per million tokens (MTok) as of the `2026-12-25` snapshot. The tables below give list prices. When a provider offers a time-limited promotional rate, the table stores the promotional price with its expiration date, and cost estimates use whichever rate applies on the date of the run.

The role column says how Aparture uses each model. It follows the providers' own model-choice pages, read on 2026-12-25 ([Anthropic](https://platform.claude.com/docs/en/about-claude/models/choosing-a-model), [OpenAI](https://developers.openai.com/api/docs/models), [Google](https://aistudio.google.com/docs/choosing-a-model), and [xAI](https://docs.grok.com/developers/models)):

- **Flagship**: the strongest choice, for the stages that matter most.
- **Main**: recommended for most work.
- **Small**: for high-volume, simple calls.
- **Backup**: a substitute for another model in the table, marked "(backup)" in Settings.

### Anthropic (Claude)

| User-facing ID      | API ID              | Role     | Input / Output | Context | 30-day retention required |
| ------------------- | ------------------- | -------- | -------------- | ------- | ------------------------- |
| `claude-fable-5.2`  | `claude-fable-5-2`  | Flagship | $8 / $40       | 1M      | Yes                       |
| `claude-opus-5.6`   | `claude-opus-5-6`   | Main     | $4 / $20       | 1M      | Yes                       |
| `claude-sonnet-5.6` | `claude-sonnet-5-6` | Main     | $2 / $10       | 1M      | No                        |
| `claude-haiku-5.5`  | `claude-haiku-5-5`  | Small    | $0.10 / $0.50  | 1M      | No                        |
| `claude-opus-5.5`   | `claude-opus-5-5`   | Backup   | $4 / $20       | 1M      | No                        |

Haiku 5.5's `$0.10 / $0.50` rate applies to prompts up to 100K tokens; prompts exceeding 100K tokens bill at `$0.50 / $2.50`, which long manuscripts on `pdfModel` can reach.

Check two properties before you select a Fable or Opus model:

- **Reasoning tokens bill as output**: Thinking cannot be disabled on the Fable, Opus, and Sonnet models above, and reasoning tokens are billed at the model's output rate.
- **Some models require 30-day data retention**: Anthropic serves Fable 5.2 and Opus 5.6 only to organizations with 30-day data retention; under zero-data-retention policies, their requests fail with an HTTP 400 error. If one of these models returns 400 while Sonnet succeeds on the same key, check your organization's retention setting, or use `claude-opus-5.5`, which has no such requirement.

Claude Mythos is restricted to Project Glasswing participants and is not included in the default registry; users with access can add it to `utils/models.js` by copying a Fable entry and updating the model IDs.

### OpenAI (GPT)

| User-facing ID  | API ID          | Role     | Input / Output | Cached input |
| --------------- | --------------- | -------- | -------------- | ------------ |
| `gpt-6.3-astra` | `gpt-6.3-astra` | Flagship | $8 / $40       | $0.40        |
| `gpt-6.2-sol`   | `gpt-6.2-sol`   | Main     | $2 / $10       | $0.10        |
| `gpt-6.1-terra` | `gpt-6.1-terra` | Main     | $1 / $5        | $0.05        |
| `gpt-6-luna`    | `gpt-6-luna`    | Small    | $0.10 / $0.50  | $0.01        |

Listed prices reflect standard-tier rates for prompts up to 272K tokens. OpenAI automatically caches repeated prompt prefixes (such as the scoring rubric and your research profile), billing cached prefix tokens at the discounted rate in the final column.

### Google (Gemini)

| User-facing ID      | API ID              | Role     | Input / Output | Free tier  |
| ------------------- | ------------------- | -------- | -------------- | ---------- |
| `gemini-4-neon`     | `gemini-4-neon`     | Flagship | $3 / $15       | No         |
| `gemini-helium`     | `gemini-helium`     | Main     | $1.50 / $7.50  | Low limits |
| `gemini-4-carbon`   | `gemini-4-carbon`   | Backup   | $4 / $20       | No         |
| `gemini-4-hydrogen` | `gemini-4-hydrogen` | Backup   | $1.50 / $7.50  | Low limits |

Google describes Helium as its general-purpose model and Neon as a deeper reasoner that is faster than Carbon. Carbon is built for long background work, so Aparture keeps it as a backup for Neon. Helium replaced Hydrogen at the same price. Google's free tier covers Helium and Hydrogen with a daily request limit too low for a normal run; see [Google setup](/getting-started/api-keys-google#free-tier).

Gemini models use thinking tokens by default, which Google bills at the output token rate and Aparture includes in its post-run cost summaries. The quick filter and the quick summaries need little reasoning, so Aparture asks for each model's lowest thinking level there (`minimal` on Helium, `low` on the others). The other stages use the model's own default. Google rejects requests from unrestricted standard API keys; see [Google setup](/getting-started/api-keys-google#_2-create-an-api-key) for key restriction setup.

Aparture sets two more options on every Gemini request. It asks for the embedded text of each PDF together with the page images, because Helium reads only the images by default. It also turns off prompt-cache writes, which Google bills on these models from 2027-01-12 (see [Google setup](/getting-started/api-keys-google#per-model-pricing)).

### xAI (Grok)

| User-facing ID | API ID     | Role  | Input / Output | Cached input | Context |
| -------------- | ---------- | ----- | -------------- | ------------ | ------- |
| `grok-4.7`     | `grok-4.7` | Main  | $2 / $6        | $0.50        | 500K    |
| `grok-4.3`     | `grok-4.3` | Small | $1.25 / $2.50  | $0.20        | 1M      |

xAI recommends Grok 4.7 for all text work and offers no low-cost model. Grok 4.3 takes the small role because it costs less and reasons less by default. When a prompt reaches 200K tokens, both models bill the whole request at twice these rates. Reasoning cannot be turned off on Grok 4.7, and reasoning tokens bill as output.

Aparture converts each PDF to page text and page images for Grok, because the Grok API only searches an attached PDF (see [xAI setup](/getting-started/api-keys-xai#how-grok-reads-a-paper)).

### OpenRouter

| User-facing ID                                 | API ID                              | Role  | Input / Output | Context |
| ---------------------------------------------- | ----------------------------------- | ----- | -------------- | ------- |
| `openrouter/meta/muse-spark-1.3`               | `meta/muse-spark-1.3`               | Main  | $1.25 / $4.25  | 1M      |
| `openrouter/deepseek/deepseek-v4.1-flash-1214` | `deepseek/deepseek-v4.1-flash-1214` | Main  | $0.15 / $0.60  | 1M      |
| `openrouter/meta/muse-ember-1.1`               | `meta/muse-ember-1.1`               | Small | $0.07 / $0.35  | 1M      |

OpenRouter passes each request on to a company that hosts the model. The roles of these models follow their makers' descriptions, because Aparture has not been compared on them. Any other OpenRouter model works once you [name it in `.env.local`](/getting-started/api-keys-openrouter#other-models-on-openrouter).

Aparture converts each PDF to page text for these models and adds page images for the ones in the table. After a run, the Download Report card adds up what OpenRouter charged in each stage.

### Your own server

A model that you run with Ollama, LM Studio, vLLM, or a similar program can fill any slot. It appears in the model menus once `.env.local` holds the server's address and the model's name (see [Your own model server](/getting-started/local-models)).

### Models removed from the registry

| Removed                                                                  | Saved configs move to |
| ------------------------------------------------------------------------ | --------------------- |
| `claude-fable-5.1`, `claude-fable-5`                                     | `claude-fable-5.2`    |
| `claude-opus-5`, `claude-opus-4.8`, `claude-opus-4.7`, `claude-opus-4.6` | `claude-opus-5.5`     |
| `claude-sonnet-5.5`, `claude-sonnet-5`, `claude-sonnet-4.6`              | `claude-sonnet-5.6`   |
| `claude-haiku-4.5`                                                       | `claude-haiku-5.5`    |
| `gpt-6-astra`                                                            | `gpt-6.3-astra`       |
| `gpt-6.1-sol`, `gpt-5.6-sol`, `gpt-5.4`                                  | `gpt-6.2-sol`         |
| `gpt-5.6-terra`                                                          | `gpt-6.1-terra`       |
| `gpt-5.6-luna`, `gpt-5.4-mini`, `gpt-5.4-nano`                           | `gpt-6-luna`          |
| Every Gemini Flash and Flash-Lite model, `gemini-2.5-pro`                | `gemini-helium`       |
| `gemini-3.1-pro` (preview)                                               | `gemini-4-neon`       |
| `gemini-4-argon`                                                         | `gemini-4-carbon`     |

When Aparture loads a saved configuration on startup, any removed model ID in any slot (including `refusalFallbackModel` and `notebookLMModel`) is migrated automatically to its replacement. The table above covers the October and December 2026 updates; `RETIRED_MODEL_REMAP` in `hooks/useAnalyzerPersistence.js` holds the full list, including older IDs. Google's replacements follow the upgrade advice on its model-choice page, except that Flash-Lite models also move to Helium. Older Opus models move to Opus 5.5 because Opus 5.6 rejects requests from organizations with zero data retention. Saved configurations that use a model still in the table keep it.

The replacement costs more in these cases, so check the affected slots in Settings:

- **Flash-Lite to Helium**: at least 3 times the price per token. On the 100-paper reference run below, the filter and quick summaries together go from about $0.07 with `gemini-3.5-flash-lite` to $0.26.
- **`gemini-2.5-flash` and `gemini-3-flash` to Helium**: higher input and output prices.
- **`gemini-2.5-pro` to Helium**: a higher input price and a lower output price.
- **`gemini-3.8-flash` and `gemini-3.6-flash` to Helium**: twice the price until their promotion ends on 2026-12-31, then the same.
- **`gemini-3.1-pro` to Neon**: higher input and output prices, and Neon requires a paid project.

## Per-stage recommendations

Each stage places different demands on throughput, calibration, and long-context comprehension:

- **`filterModel` (fast, low-cost abstract triage)**: Stage 2 classifies every fetched abstract into <span class="verdict is-yes">YES</span>, <span class="verdict is-maybe">MAYBE</span>, or <span class="verdict is-no">NO</span> with a one-sentence summary. Small models handle it well.
- **`scoringModel` (calibrated batch ranking)**: Stage 3 assigns 0.0–10.0 relevance scores that determine which papers advance to Stage 4. `gpt-6.1-terra` is a lower-cost alternative to `gpt-6.2-sol`, and `claude-haiku-5.5` or `gpt-6-luna` can work when your profile boundaries are sharply defined.
- **`postProcessingModel` (comparative Review Model)**: Stage 3.5 re-evaluates top candidates in comparative batches. The **Review Model** dropdown appears under **Enable Post-Processing** in Settings and does not follow `scoringModel`; if you operate without a Google API key, switch it to your active provider or uncheck **Enable Post-Processing**.
- **`pdfModel` (deep multimodal manuscript analysis)**: Stage 4 reads full PDFs (including figures, equations, and tables) at tens of thousands of tokens per paper and writes the technical reports that ground the briefing. A flagship model can be used here, though its per-paper cost multiplies across the full `maxDeepAnalysis` set.
- **`briefingModel` (long-context editorial synthesis and audit)**: Stage 5 synthesizes all final-round full reports alongside your profile in one call and runs the hallucination audit on the same slot. Because `briefingModel` runs once per briefing (plus audit) rather than once per paper, a flagship model (`gemini-4-neon`, `claude-fable-5.2`, or `gpt-6.3-astra`) adds a bounded cost here.
- **`quickSummaryModel` (compact text compression)**: Any small model handles the ~300-word Stage 4 report compression cleanly.

### Models by stage and provider

This table is the lineup Aparture suggests when one provider runs every stage. The Google column is the default on a new install:

| Slot                        | Google          | Anthropic           | OpenAI        | xAI        | OpenRouter                       |
| --------------------------- | --------------- | ------------------- | ------------- | ---------- | -------------------------------- |
| `filterModel`               | `gemini-helium` | `claude-haiku-5.5`  | `gpt-6-luna`  | `grok-4.3` | `openrouter/meta/muse-ember-1.1` |
| `scoringModel`              | `gemini-helium` | `claude-sonnet-5.6` | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |
| `postProcessingModel`       | `gemini-helium` | `claude-sonnet-5.6` | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |
| `pdfModel`                  | `gemini-helium` | `claude-opus-5.6`   | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |
| `quickSummaryModel`         | `gemini-helium` | `claude-haiku-5.5`  | `gpt-6-luna`  | `grok-4.3` | `openrouter/meta/muse-ember-1.1` |
| `briefingModel`             | `gemini-helium` | `claude-opus-5.6`   | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |
| `notebookLMModel`           | `gemini-helium` | `claude-opus-5.6`   | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |
| **100-paper reference run** | **~$1.85**      | **~$3.96**          | **~$2.14**    | **~$2.05** | **~$1.23**                       |

## Example configurations

The planning figures below use Aparture's built-in token estimator (`lib/analyzer/costEstimate.js`) on a standard reference run: 100 papers fetched, 50 scored and post-processed, 20 analyzed in full as PDFs, and 1 synthesized briefing covering those 20 papers. Thinking tokens are billed as output tokens and are not included in pre-run projections, so runs on thinking-enabled models bill higher than the baseline figures. Live pre-stage estimates appear at Gates 2 and 3, and actual post-run token costs appear on the Download Report card.

### Default (Aparture ships with this)

Every slot uses `gemini-helium`, so one Google API key covers the whole pipeline. The estimated cost for the 100-paper reference run is approximately `$1.85` at list pricing. A normal run needs a paid key, because the free tier's daily request limit is too low (see [Google API key setup](/getting-started/api-keys-google#free-tier)).

### Stronger reading on Google

Moving `briefingModel` to `gemini-4-neon` brings the 100-paper reference run to approximately `$2.09`, because the briefing stage runs once per briefing. Moving `pdfModel` to Neon as well brings it to approximately `$3.21`.

### Lower cost with a small model

Moving `filterModel` and `quickSummaryModel` to `claude-haiku-5.5` or `gpt-6-luna` brings the 100-paper reference run to approximately `$1.61`. Those two stages send about half of a run's requests, so this also reduces the number of calls to Google. It requires a second API key.

### Mixed providers

Combining several providers lets you assign each stage to a specialized tier (requiring valid API keys for Google, Anthropic, and OpenAI):

| Slot                  | Model               |
| --------------------- | ------------------- |
| `filterModel`         | `claude-haiku-5.5`  |
| `scoringModel`        | `claude-sonnet-5.6` |
| `postProcessingModel` | `gemini-helium`     |
| `pdfModel`            | `gpt-6.2-sol`       |
| `briefingModel`       | `gemini-helium`     |
| `quickSummaryModel`   | `gpt-6-luna`        |

The estimated cost for the 100-paper reference run is approximately `$2.03` at list pricing, with prompt caching reducing repeated prefix costs on the Anthropic and OpenAI stages. Single-provider lineups with per-stage cost tables are detailed on the [Google](/getting-started/api-keys-google#_5-recommended-models), [Anthropic](/getting-started/api-keys-anthropic#_5-recommended-models), [OpenAI](/getting-started/api-keys-openai#_6-recommended-models), [xAI](/getting-started/api-keys-xai#_5-recommended-models), and [OpenRouter](/getting-started/api-keys-openrouter#_5-recommended-models) setup pages.

## Adaptive thinking on Anthropic

Every current Claude model in the registry supports adaptive thinking, allocating additional reasoning tokens to complex prompts and fewer to routine ones. Aparture passes `thinking: {type: "adaptive"}` automatically on all Anthropic models where `supportsAdaptiveThinking` is enabled in `utils/models.js`. For custom model IDs outside the table, the adapter infers support from the model family and version.

Aparture leaves the reasoning effort parameter at each model's provider default and allows Anthropic calls 64,000 output tokens so that reasoning tokens do not truncate a long briefing. Unused output budget is not billed. Because thinking tokens bill at the output rate, they provide the highest return on `pdfModel` and `briefingModel`.

::: tip Anthropic prompt caching
Aparture enables ephemeral prompt caching on every Anthropic request. Because the scoring rubric and your research profile sit in the shared prompt prefix, subsequent batches within the cache window read that prefix at a steep discount while only the per-paper abstracts or PDFs bill as fresh input tokens. The server logs `[anthropic cache] read=N create=N` to the terminal after each call so you can verify cache hits.
:::

## When the registry changes

Whenever `utils/models.js` is refreshed, older models are retired and mapped automatically to a current equivalent on config load. User-facing model IDs in Settings remain stable across minor provider snapshot renames because `utils/models.js` maps each user-facing ID to its current provider API string in a single file.

---

**Registry snapshot 2026-12-25.** Pricing metadata is defined in `utils/models.js` (`inputPerMTok`, `outputPerMTok`, and `promo` blocks with expiration dates). Consult the official provider pricing pages for the latest rates:

- Anthropic: [platform.claude.com/docs/en/docs/about-claude/models](https://platform.claude.com/docs/en/docs/about-claude/models)
- OpenAI: [developers.openai.com/api/docs/pricing](https://developers.openai.com/api/docs/pricing)
- Google: [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing)
- xAI: [docs.grok.com/developers/pricing](https://docs.grok.com/developers/pricing)
- OpenRouter: [openrouter.ai/models](https://openrouter.ai/models)

## Next

Continue to [The pipeline →](/concepts/pipeline) to see how each stage processes papers and passes data to the next model slot.

Related guides:

- [**API keys**](/getting-started/api-keys): Configure API keys for Anthropic, Google, OpenAI, xAI, and OpenRouter, or connect your own server.
- [**Tuning the pipeline**](/using/tuning-the-pipeline): Adjust concurrency, batch sizes, candidate counts, and review gates alongside model slots.
- [**Reading a briefing**](/using/reading-a-briefing): Inspect what `briefingModel` produces and compare configurations via Generation details.
