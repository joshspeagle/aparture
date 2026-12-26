# Model selection

A run has five steps that call a model, and each step has its own setting. You can use a small model where many papers are read and a strong one where the text matters most.

## The steps

Open <span class="ui-action">Settings</span> and choose a model for each step under **Models**. The name in the last column is the one in `config.json` in the [memory folder](/add-ons/agent-skill#the-memory-folder).

| Step     | What the model does                                                        | Name in `config.json` |
| -------- | -------------------------------------------------------------------------- | --------------------- |
| Grading  | Grades every abstract, in groups of about 40                               | `grading`             |
| Ranking  | Puts up to 60 papers in order and chooses the ones to read in full         | `ranking`             |
| Reading  | Reads the text of each chosen paper and writes notes                       | `reading`             |
| Writing  | Writes the briefing, corrects it, and proposes a change to your profile    | `writing`             |
| Checking | Compares the briefing with its sources, and reads the page as a new reader | `checking`            |

Without a choice of yours, every step uses a model of the first provider that has a key in `.env.local`, in the order Google, Anthropic, OpenAI, xAI, and OpenRouter. [Models by step and provider](#models-by-step-and-provider) lists these defaults. A model on your own server is used only for the steps that you set to it.

The podcast has a setting of its own on its card, which starts at the writing model.

## Current lineup

The model table in `utils/models.js` holds the current models of each provider, and a few backups, with their price in US dollars per million tokens (MTok) read on 2026-12-25. The tables below give the same list prices.

The role column says how Aparture uses each model. It follows the providers' own model-choice pages, read on 2026-12-25 ([Anthropic](https://platform.claude.com/docs/en/about-claude/models/choosing-a-model), [OpenAI](https://developers.openai.com/api/docs/models), [Google](https://aistudio.google.com/docs/choosing-a-model), and [xAI](https://docs.grok.com/developers/models)):

- **Flagship**: the strongest choice, for the steps that matter most.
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

Haiku 5.5's `$0.10 / $0.50` rate applies to prompts up to 100K tokens; prompts exceeding 100K tokens bill at `$0.50 / $2.50`, which a very long paper in the reading step can reach.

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

Listed prices reflect standard-tier rates for prompts up to 272K tokens. OpenAI caches repeated prompt prefixes automatically and bills them at the rate in the last column. Aparture's cost figures count them at the full input price.

### Google (Gemini)

| User-facing ID      | API ID              | Role     | Input / Output | Free tier  |
| ------------------- | ------------------- | -------- | -------------- | ---------- |
| `gemini-4-neon`     | `gemini-4-neon`     | Flagship | $3 / $15       | No         |
| `gemini-helium`     | `gemini-helium`     | Main     | $1.50 / $7.50  | Low limits |
| `gemini-4-carbon`   | `gemini-4-carbon`   | Backup   | $4 / $20       | No         |
| `gemini-4-hydrogen` | `gemini-4-hydrogen` | Backup   | $1.50 / $7.50  | Low limits |

Google describes Helium as its general-purpose model and Neon as a deeper reasoner that is faster than Carbon. Carbon is built for long background work, so Aparture keeps it as a backup for Neon. Helium replaced Hydrogen at the same price. Google's free tier covers Helium and Hydrogen with a daily request limit too low for a normal run; see [Google setup](/getting-started/api-keys-google#free-tier).

Gemini models use thinking tokens by default, which Google bills at the output rate, and Aparture counts them in the cost of a run. Google rejects requests from unrestricted standard API keys ([Google setup](/getting-started/api-keys-google#_2-create-an-api-key)).

Aparture turns prompt-cache writes off on every Gemini request, because Google bills them on these models from 2027-01-12.

### xAI (Grok)

| User-facing ID | API ID     | Role  | Input / Output | Cached input | Context |
| -------------- | ---------- | ----- | -------------- | ------------ | ------- |
| `grok-4.7`     | `grok-4.7` | Main  | $2 / $6        | $0.50        | 500K    |
| `grok-4.3`     | `grok-4.3` | Small | $1.25 / $2.50  | $0.20        | 1M      |

xAI recommends Grok 4.7 for all text work and offers no low-cost model. Grok 4.3 takes the small role because it costs less and reasons less by default. When a prompt reaches 200K tokens, both models bill the whole request at twice these rates. Reasoning cannot be turned off on Grok 4.7, and reasoning tokens bill as output.

### OpenRouter

| User-facing ID                                 | API ID                              | Role  | Input / Output | Context |
| ---------------------------------------------- | ----------------------------------- | ----- | -------------- | ------- |
| `openrouter/meta/muse-spark-1.3`               | `meta/muse-spark-1.3`               | Main  | $1.25 / $4.25  | 1M      |
| `openrouter/deepseek/deepseek-v4.1-flash-1214` | `deepseek/deepseek-v4.1-flash-1214` | Main  | $0.15 / $0.60  | 1M      |
| `openrouter/meta/muse-ember-1.1`               | `meta/muse-ember-1.1`               | Small | $0.07 / $0.35  | 1M      |

OpenRouter passes each request on to a company that hosts the model. The roles of these models follow their makers' descriptions, because Aparture has not been compared on them. Any other OpenRouter model works once you [name it in `.env.local`](/getting-started/api-keys-openrouter#other-models-on-openrouter).

OpenRouter reports what it charged for each call, and Aparture counts that amount in the cost of a run.

### Your own server

A model that you run with Ollama, LM Studio, vLLM, or a similar program can take any step. It appears in the model menus once `.env.local` holds the server's address and the model's name (see [Your own model server](/getting-started/local-models)).

### Models removed from the table

A model that is named in `config.json` and is no longer in these tables stops a run at its start, with a message that names the step. Choose another model for the step in Settings.

## Models by step and provider {#models-by-step-and-provider}

These are the defaults when a provider's key is the first one that Aparture finds:

| Step     | Google          | Anthropic           | OpenAI        | xAI        | OpenRouter                       |
| -------- | --------------- | ------------------- | ------------- | ---------- | -------------------------------- |
| Grading  | `gemini-helium` | `claude-sonnet-5.6` | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |
| Ranking  | `gemini-helium` | `claude-opus-5.6`   | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |
| Reading  | `gemini-helium` | `claude-opus-5.6`   | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |
| Writing  | `gemini-helium` | `claude-opus-5.6`   | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |
| Checking | `gemini-helium` | `claude-sonnet-5.6` | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |

## What to consider

- **Reading costs the most.** It is one call for each paper, with the whole text in the prompt. A cheaper model here lowers the price of a run more than anywhere else.
- **Writing is a few calls for each run.** A stronger model adds a bounded cost here.
- **Checking works better with another model than the writer's**, because a model can miss its own errors. Only the Anthropic defaults use two models.
- **You can mix providers.** Each step needs the key of its own provider.

[API keys](/getting-started/api-keys#cost) gives planning figures for a run with the defaults of each provider.

## Thinking tokens

Every current Claude model decides for itself how much to reason (adaptive thinking), and Aparture turns this on. Reasoning is billed at the output rate at every provider. Aparture leaves the amount of reasoning at each model's default, except that it asks the Muse models on OpenRouter for high effort.

A Claude call may use up to 64,000 output tokens, and unused tokens are not billed.

---

**Prices read on 2026-12-25.** Check the providers' pages for current rates:

- Anthropic: [platform.claude.com/docs/en/docs/about-claude/models](https://platform.claude.com/docs/en/docs/about-claude/models)
- OpenAI: [developers.openai.com/api/docs/pricing](https://developers.openai.com/api/docs/pricing)
- Google: [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing)
- xAI: [docs.grok.com/developers/pricing](https://docs.grok.com/developers/pricing)
- OpenRouter: [openrouter.ai/models](https://openrouter.ai/models)

## Next

- [API keys](/getting-started/api-keys)
- [Changing the settings](/using/tuning-the-pipeline)
