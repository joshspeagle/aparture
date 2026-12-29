# Models for each step

A run has five steps that use a model, and each step has its own setting. The model can come from a provider or from [your own server](/start/own-server). The skill uses the model of its product for every step and ignores these settings.

## What each step needs {#needs}

Choose a model whose context (the text that it can take in one call, with its reply) covers the last column. This matters most for a local model, because its context is set by you and by the memory of your computer.

| Step         | What the model does                                                        | What it has to do well                                |  Calls | Tokens for a call |
| ------------ | -------------------------------------------------------------------------- | ----------------------------------------------------- | -----: | ----------------: |
| **Grading**  | Grades every abstract                                                      | Judge 40 abstracts by one standard                    |      3 |            27,000 |
| **Ranking**  | Puts the best papers in order and chooses the ones to read in full         | Compare up to 60 papers                               |      1 |            42,000 |
| **Reading**  | Reads the text of each chosen paper and writes notes                       | Follow a long technical text and copy quotes exactly  |     12 |  35,000 to 82,000 |
| **Writing**  | Writes the briefing, corrects it, and proposes a change to your profile    | Explain clearly and claim no more than the notes do   | 2 or 3 | 76,000 to 130,000 |
| **Checking** | Compares the briefing with its sources, and reads the page as a new reader | Find a claim that differs from its source in one word |      4 | 66,000 to 120,000 |

The numbers are estimates for a run with 100 new abstracts and 12 full reads. A token is a piece of a word. The last column holds the prompt and Aparture's allowance for the reply, and a model that reasons for long needs more.

- **Reading:** The higher number is for the longest papers.
- **Writing and checking:** The higher number applies when your memory folder has long notes on similar papers. Each call needs about 40,000 tokens (30,000 for checking) and 3,000 to 7,500 more for each full read, so a run with fewer full reads fits into a shorter context.
- **Podcasts:** A [plan or a script](/use/podcast) needs about 40,000 tokens for each call when the briefing explains 12 papers.

## How to choose {#choose}

- **To lower the cost,** start with reading. It is one call for each paper with its whole text, and about half of the bill with every provider.
- **To get a better page,** start with writing. Writing takes two or three calls, so a stronger model adds little to the cost.
- **To find more errors,** let another model than the writer do the checking, because a model can miss its own errors. The defaults use the models of one provider, so that one key is enough.
- **To keep texts on your computer,** use your own server for every step.
- **To judge a change,** keep the other steps as they are, and compare the pages of a few days. [Judge the first briefing](/start/own-server#judge) lists what to look at.

You can mix providers when each has a key, and add models on your own server to any step. The podcast card has a model menu of its own, which starts at the writing model.

## The defaults {#defaults}

Without a choice of yours, every step uses the default of the first provider that has a key, in the order Google, Anthropic, OpenAI, xAI, and OpenRouter. A model on your own server is used only for the steps that you set to it.

| Provider   | Grading and checking             | Ranking, reading, and writing    |
| ---------- | -------------------------------- | -------------------------------- |
| Anthropic  | `claude-sonnet-5.6`              | `claude-opus-5.6`                |
| Google     | `gemini-helium`                  | `gemini-helium`                  |
| OpenAI     | `gpt-6.2-sol`                    | `gpt-6.2-sol`                    |
| OpenRouter | `openrouter/meta/muse-spark-1.3` | `openrouter/meta/muse-spark-1.3` |
| xAI        | `grok-4.7`                       | `grok-4.7`                       |

In `config.json`, the steps are named `grading`, `ranking`, `reading`, `writing`, and `checking`.

## Models and prices {#prices}

These models are in every model menu. Prices are in US dollars per million tokens as of December 2026, and the reasoning of a model is billed as output. A flagship is the provider's strongest model, a main model suits most work, a small one suits many simple calls, and a backup stands in for another model of the table.

| Provider   | Model                                          | Role     | Input / Output |
| ---------- | ---------------------------------------------- | -------- | -------------- |
| Anthropic  | `claude-fable-5.2`                             | Flagship | $8 / $40       |
| Anthropic  | `claude-opus-5.6`                              | Main     | $4 / $20       |
| Anthropic  | `claude-sonnet-5.6`                            | Main     | $2 / $10       |
| Anthropic  | `claude-haiku-5.5`                             | Small    | $0.10 / $0.50  |
| Anthropic  | `claude-opus-5.5`                              | Backup   | $4 / $20       |
| Google     | `gemini-4-neon`                                | Flagship | $3 / $15       |
| Google     | `gemini-helium`                                | Main     | $1.50 / $7.50  |
| Google     | `gemini-4-carbon`                              | Backup   | $4 / $20       |
| Google     | `gemini-4-hydrogen`                            | Backup   | $1.50 / $7.50  |
| OpenAI     | `gpt-6.3-astra`                                | Flagship | $8 / $40       |
| OpenAI     | `gpt-6.2-sol`                                  | Main     | $2 / $10       |
| OpenAI     | `gpt-6.1-terra`                                | Main     | $1 / $5        |
| OpenAI     | `gpt-6-luna`                                   | Small    | $0.10 / $0.50  |
| OpenRouter | `openrouter/meta/muse-spark-1.3`               | Main     | $1.25 / $4.25  |
| OpenRouter | `openrouter/deepseek/deepseek-v4.1-flash-1214` | Main     | $0.15 / $0.60  |
| OpenRouter | `openrouter/meta/muse-ember-1.1`               | Small    | $0.07 / $0.35  |
| xAI        | `grok-4.7`                                     | Main     | $2 / $6        |
| xAI        | `grok-4.3`                                     | Small    | $1.25 / $2.50  |

- **Anthropic:** `claude-haiku-5.5` costs five times as much for a prompt over 100,000 tokens. `claude-fable-5.2` and `claude-opus-5.6` need an organization that [keeps data for 30 days](/start/keys#anthropic).
- **Google:** `gemini-helium` and `gemini-4-hydrogen` have a [free tier](/start/keys#google) with a low daily limit. The other two need billing.
- **OpenAI:** The prices hold for prompts up to 272,000 tokens.
- **OpenRouter:** Aparture counts what OpenRouter charged for a call once it is finished. OpenRouter also sets credit aside for the longest reply that a call can give, so a low balance can stop a run with HTTP 402 before the credit is used up. You can [add other models](/start/keys#openrouter).
- **xAI:** Both models cost twice as much for a prompt of 200,000 tokens or more.

The providers' pages have the present prices: [Anthropic](https://claude.com/pricing), [Google](https://aistudio.google.com/docs/pricing), [OpenAI](https://developers.openai.com/api/docs/pricing), [OpenRouter](https://openrouter.ai/models), and [xAI](https://docs.grok.com/developers/pricing).
