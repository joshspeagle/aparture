# API keys

Aparture routes LLM requests through Anthropic ([Claude](https://claude.com)), OpenAI ([GPT](https://chatgpt.com)), Google ([Gemini](https://gemini.google.com)), xAI ([Grok](https://grok.com)), or [OpenRouter](https://openrouter.ai), which reaches the models of many other companies. It can also use a model on [your own server](/getting-started/local-models). You need at least one of these to run the pipeline, and you can mix providers across pipeline stages or add additional keys later without changing your existing setup.

## TL;DR

Choose one provider to get started. If you do not have an existing preference, **start with Google AI**. Every default model slot uses Gemini Helium, so one key covers the whole pipeline without changing any setting. A normal daily run needs billing turned on, because the free tier's limits are too low.

## Pick a provider

Models from Anthropic, Google, and OpenAI perform well across Aparture's filtering, scoring, PDF reading, and synthesis stages, so the choice between them primarily comes down to billing structure and account setup. Grok is an option if you already have an xAI API account.

<div class="landing-cards">

<a class="landing-card" href="/aparture/getting-started/api-keys-anthropic.html">
  <h3>Anthropic Claude</h3>
  <p>New accounts receive a one-time ~$5 starter credit. Every current Claude model supports adaptive thinking, and Aparture caches the rubric and your profile across Anthropic calls.</p>
</a>

<a class="landing-card" href="/aparture/getting-started/api-keys-google.html">
  <h3>Google Gemini</h3>
  <p>One key covers every default model slot. A normal daily run needs a paid billing account, because the free tier's limits are too low. Older unrestricted keys must be restricted to the Gemini API.</p>
</a>

<a class="landing-card" href="/aparture/getting-started/api-keys-openai.html">
  <h3>OpenAI GPT</h3>
  <p>API calls require prepaid credit ($5 is sufficient for several runs), and OpenAI caches repeated prompt prefixes automatically.</p>
</a>

<a class="landing-card" href="/aparture/getting-started/api-keys-xai.html">
  <h3>xAI Grok</h3>
  <p>API calls require prepaid credit. xAI has no small, low-cost model, and Aparture converts each PDF to page text and images because Grok does not read PDFs directly.</p>
</a>

<a class="landing-card" href="/aparture/getting-started/api-keys-openrouter.html">
  <h3>OpenRouter</h3>
  <p>One prepaid key reaches models from Meta, DeepSeek, Mistral, Qwen, and others. OpenRouter and the company that hosts the model both receive your requests. Aparture has not been compared on these models.</p>
</a>

<a class="landing-card" href="/aparture/getting-started/local-models.html">
  <h3>Your own server</h3>
  <p>Aparture can use a model that runs on your computer with Ollama, LM Studio, or vLLM. Reading papers and writing the briefing need a context of about 64,000 tokens.</p>
</a>

</div>

## After you get your key

Once you have generated an API key from your chosen provider, complete these steps in Aparture:

1. Open `.env.local` in the repository root and confirm that `ACCESS_PASSWORD` is set (see the [install page](/getting-started/install#_3-set-a-local-access-password) if you have not set a password yet).
2. Add your API key under the corresponding environment variable name:
   - `CLAUDE_API_KEY=sk-ant-api03-...` for Anthropic
   - `GOOGLE_AI_API_KEY=...` for Google (pasted exactly as shown in Google AI Studio)
   - `OPENAI_API_KEY=sk-proj-...` for OpenAI
   - `XAI_API_KEY=xai-...` for xAI
   - `OPENROUTER_API_KEY=sk-or-...` for OpenRouter
3. Restart `npm run dev` if the server is already running, because Next.js loads `.env.local` at startup.
4. Run the [API Setup Check](/getting-started/verify-setup#step-0-api-setup-check-free) in the UI to verify your key, configured model IDs, and request syntax at zero token cost.
5. Run the [Minimal API Test](/getting-started/verify-setup) in the UI to execute a five-paper end-to-end test run.

Because Aparture's default model slots all point to Google Gemini models, users starting with another provider should switch their active model slots in Settings to their configured provider before running the Minimal API Test, as detailed in the provider-specific guides.

## How Aparture uses models

Aparture provides six pipeline model slots (filter, scoring, post-processing, PDF analysis, briefing, and quick summaries) plus one slot for the podcast add-on. Assigning appropriate model tiers to each stage balances synthesis quality and daily cost; [Model selection](/concepts/model-selection) explains the trade-offs in detail, and each provider guide recommends a complete single-provider lineup.

The recommended Claude and GPT lineups pair a small, low-cost model for the quick filter and quick summaries with stronger models for scoring, full-PDF reading, and briefing synthesis. The Grok lineup uses the lower-priced Grok 4.3 for those two stages. The default Google lineup uses Gemini Helium for every stage and asks it for minimal reasoning on the filter and the quick summaries.

For a walkthrough of how each stage appears during a run, see [Your first briefing](/using/first-briefing).

## Cost at a glance

During a run, the quick filter evaluates every fetched abstract, abstract scoring evaluates the papers that pass the filter, PDF analysis reads the top $N$ papers in full (defaulting to 30, controlled by **Papers to Analyze** in Settings), and briefing synthesis and auditing run once at the end. Because Stage 4 caps full-PDF reads at the top $N$ papers, total run cost flattens out even when daily submission volume is large.

The tables below use the same per-paper token planning estimates that power the in-app review gate projections. The 100-paper reference run fetches 100 papers, scores and post-processes 50, and reads 20 PDFs in full; the 250-paper run scores 125, post-processes 50 (the default cap), and reads 30 PDFs (where the default PDF cap binds). Figures reflect uncached list pricing and exclude adaptive-thinking or reasoning tokens, which are billed at output token rates. Individual stage rows are rounded to the nearest cent, so column sums may differ from the unrounded total by a cent or two.

### Anthropic

| Stage            | Model               | 100 papers in | 250 papers in |
| ---------------- | ------------------- | ------------: | ------------: |
| Filter           | Claude Haiku 5.5    |         $0.01 |         $0.03 |
| Scoring          | Claude Sonnet 5.6   |         $0.18 |         $0.45 |
| Post-processing  | Claude Sonnet 5.6\* |         $0.13 |         $0.13 |
| PDF analysis     | Claude Opus 5.6     |         $3.00 |         $4.50 |
| Briefing + audit | Claude Opus 5.6     |         $0.63 |         $0.86 |
| Quick summaries  | Claude Haiku 5.5    |         $0.01 |         $0.01 |
| **Total / run**  |                     |    **~$3.96** |    **~$5.98** |

Assigning Claude Sonnet 5.6 to PDF analysis reduces that stage's cost by half (to roughly $1.50 on the 100-paper reference run).

### Google (the defaults)

| Stage            | Model         | 100 papers in | 250 papers in |
| ---------------- | ------------- | ------------: | ------------: |
| Filter           | Gemini Helium |         $0.15 |         $0.38 |
| Scoring          | Gemini Helium |         $0.14 |         $0.34 |
| Post-processing  | Gemini Helium |         $0.10 |         $0.10 |
| PDF analysis     | Gemini Helium |         $1.13 |         $1.69 |
| Briefing + audit | Gemini Helium |         $0.24 |         $0.32 |
| Quick summaries  | Gemini Helium |         $0.11 |         $0.16 |
| **Total / run**  |               |    **~$1.85** |    **~$2.98** |

### OpenAI

| Stage            | Model         | 100 papers in | 250 papers in |
| ---------------- | ------------- | ------------: | ------------: |
| Filter           | GPT-6 Luna    |         $0.01 |         $0.03 |
| Scoring          | GPT-6.2 Sol   |         $0.18 |         $0.45 |
| Post-processing  | GPT-6.2 Sol\* |         $0.13 |         $0.13 |
| PDF analysis     | GPT-6.2 Sol   |         $1.50 |         $2.25 |
| Briefing + audit | GPT-6.2 Sol   |         $0.32 |         $0.43 |
| Quick summaries  | GPT-6 Luna    |         $0.01 |         $0.01 |
| **Total / run**  |               |    **~$2.14** |    **~$3.30** |

### xAI

| Stage            | Model      | 100 papers in | 250 papers in |
| ---------------- | ---------- | ------------: | ------------: |
| Filter           | Grok 4.3   |         $0.09 |         $0.22 |
| Scoring          | Grok 4.7   |         $0.14 |         $0.35 |
| Post-processing  | Grok 4.7\* |         $0.11 |         $0.11 |
| PDF analysis     | Grok 4.7   |         $1.38 |         $2.07 |
| Briefing + audit | Grok 4.7   |         $0.28 |         $0.39 |
| Quick summaries  | Grok 4.3   |         $0.07 |         $0.10 |
| **Total / run**  |            |    **~$2.05** |    **~$3.23** |

### OpenRouter

| Stage            | Model            | 100 papers in | 250 papers in |
| ---------------- | ---------------- | ------------: | ------------: |
| Filter           | Muse Ember 1.1   |         $0.01 |         $0.02 |
| Scoring          | Muse Spark 1.3   |         $0.09 |         $0.23 |
| Post-processing  | Muse Spark 1.3\* |         $0.07 |         $0.07 |
| PDF analysis     | Muse Spark 1.3   |         $0.88 |         $1.32 |
| Briefing + audit | Muse Spark 1.3   |         $0.18 |         $0.25 |
| Quick summaries  | Muse Ember 1.1   |         $0.01 |         $0.01 |
| **Total / run**  |                  |    **~$1.23** |    **~$1.89** |

These figures leave out the fee that OpenRouter adds when you buy credit.

\* Stage 3.5 post-processing uses `postProcessingModel`, which stays on its Google default (`gemini-helium`) until you change it. If you do not have a Google API key configured, change the **Review Model** selector under **Enable Post-Processing** in Settings to match your active provider, or disable post-processing.

Prompt caching reduces input token costs on repeated calls within a run: Aparture marks the rubric template and research profile as cacheable on Anthropic calls, while OpenAI applies automatic prefix caching once prompts exceed its minimum token threshold. xAI also caches repeated prefixes automatically. On Gemini models, Aparture turns this caching off (see [Google setup](/getting-started/api-keys-google#per-model-pricing)). Because paper abstracts and PDFs change on every call, caching discounts apply specifically to the shared rubric-and-profile prefix.

## Can I run completely free?

Only with a model on [your own server](/getting-started/local-models), because no provider's free tier covers a normal daily run. Google's free tier covers Gemini Helium, the default in every slot, but its limits are too low for a normal daily run:

1. **Requests per day:** The 100-paper reference run sends about 100 requests, and the five-paper [Minimal API Test](/getting-started/verify-setup) sends about 18. Google shows the limit for your project in the [AI Studio dashboard](https://aistudio.google.com/) and does not publish it. Free accounts reported about 20 requests per day for Helium in December 2026.
2. **Data use:** Google uses free-tier prompts and responses to improve its products. Paid-tier requests are excluded from model training. If your research profile contains unpublished notes that you prefer to keep private, use a paid key from the start.

Moving to a paid key takes a $5 prepayment, as described on the [Google setup page](/getting-started/api-keys-google#upgrading-to-tier-1). Anthropic's one-time starter credit covers a few small runs. The [agent skill](/add-ons/agent-skill) runs inside a coding agent and needs no API key.

## Reference: provider table

Use the table below to look up key prefixes, environment variable names, and console URLs:

|                             | Anthropic (Claude)                                  | Google (Gemini)                                                         | OpenAI (GPT)                                              | xAI (Grok)                           | OpenRouter                             |
| --------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------ | -------------------------------------- |
| **Free tier**               | ~$5 starter credit, one-time                        | Limits too low for a normal run                                         | No free credit                                            | None listed                          | None used here                         |
| **Billing to start**        | Not required for starter credit                     | Needed for a normal run; $5 to start                                    | Prepaid credit; $5 to start                               | Prepaid credit                       | Prepaid credit, plus a 5.5% fee        |
| **Key format**              | `sk-ant-api03-...`                                  | `AIza...` for standard keys, which must be restricted to the Gemini API | `sk-proj-...`                                             | `xai-...`                            | `sk-or-...`                            |
| **Env var in `.env.local`** | `CLAUDE_API_KEY`                                    | `GOOGLE_AI_API_KEY`                                                     | `OPENAI_API_KEY`                                          | `XAI_API_KEY`                        | `OPENROUTER_API_KEY`                   |
| **Prompt caching**          | Wired in explicitly                                 | Turned off (Google bills cache writes from 2027-01-12)                  | Automatic                                                 | Automatic                            | Depends on the host                    |
| **Signup page**             | [platform.claude.com](https://platform.claude.com/) | [aistudio.google.com/apikey](https://aistudio.google.com/apikey)        | [platform.openai.com](https://platform.openai.com/signup) | [console.x.ai](https://console.x.ai) | [openrouter.ai](https://openrouter.ai) |

## Next

Once you have added your key to `.env.local` and restarted `npm run dev`, continue to [Verify your setup](/getting-started/verify-setup).

---

_Pricing snapshot taken 2026-12-25 from the model registry (`utils/models.js`). Provider pricing, free-tier policies, and rate-limit tiers evolve over time; check [platform.claude.com/docs](https://platform.claude.com/docs/en/docs/about-claude/models), [developers.openai.com/api/docs](https://developers.openai.com/api/docs/pricing), [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing), [docs.grok.com/developers/pricing](https://docs.grok.com/developers/pricing), and [openrouter.ai/models](https://openrouter.ai/models) before running large volumes._
