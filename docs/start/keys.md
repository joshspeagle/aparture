---
prev:
  text: Start with the app
  link: /start/app
next:
  text: Start the app
  link: /start/app#_4-start-it
---

# Providers, keys, and costs

The app and the command line can use a model provider, a model on [your own computer or server](/start/own-server), or both. The [skill](/start/skill) needs neither, because it uses the model of the product that it runs in.

## Choose where the models run {#choose}

|                      | A model provider                                | Your own server                                                                    |
| -------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------- |
| **What you need**    | An account with credit, and its key             | A program such as Ollama, LM Studio, or vLLM, and enough memory for a long context |
| **What a run costs** | [About \$1.50 to \$5](#cost) with 12 full reads | No charge for each call                                                            |
| **Where texts go**   | To the provider, with your profile and notes    | To your server                                                                     |
| **How to set it up** | [Get a key](#providers), below                  | [Local models and your own server](/start/own-server)                              |

A provider or your own server can do every step of a run. You can also mix them, because [each step has its own model](/reference/models). For example, a local model can grade the abstracts while a provider's model writes the briefing.

## Get a key {#providers}

| Provider   | Where to create the key                                                  | Name in `.env.local` | Credit                                                                          |
| ---------- | ------------------------------------------------------------------------ | -------------------- | ------------------------------------------------------------------------------- |
| Anthropic  | [platform.claude.com](https://platform.claude.com/), Settings > API Keys | `CLAUDE_API_KEY`     | Buy credit, or use the one-time credit of a new account (about \$5)             |
| Google     | [aistudio.google.com/apikey](https://aistudio.google.com/apikey)         | `GOOGLE_AI_API_KEY`  | Link a billing account and prepay at least \$5, or use the [free tier](#google) |
| OpenAI     | [platform.openai.com/api-keys](https://platform.openai.com/api-keys)     | `OPENAI_API_KEY`     | Buy at least \$5 under Settings > Billing                                       |
| OpenRouter | [openrouter.ai](https://openrouter.ai), page Keys                        | `OPENROUTER_API_KEY` | Buy credit. A card costs a fee of 5.5 percent, at least \$0.80                  |
| xAI        | [console.x.ai](https://console.x.ai), page API Keys                      | `XAI_API_KEY`        | Buy credit under Billing > API spend management                                 |

Providers bill API use separately from their chat apps, so a subscription to a chat app does not cover it.

### Add the key {#add-a-key}

1. Copy the new key at once, because most providers show it only one time.
2. Paste it into `.env.local` after its name, without spaces around `=`.
3. In <span class="ui-action">Settings</span>, click <span class="ui-action">Check the keys and models, free</span>.

With one key, every step uses a model of that provider. With several, Aparture [starts with one of them](/reference/models#defaults), and you can choose another for each step.

## What a run costs {#cost}

Reading is the most expensive step, because the model receives the whole text of each chosen paper.

<Fig name="cost" alt="A bar for each provider shows the estimated cost of one run, divided into reading, writing, and the steps of grading, ranking and checking. The totals are 5.30 dollars for Anthropic, 3.19 for OpenAI, 2.47 for xAI, 2.39 for Google and 1.63 for OpenRouter.">

The estimated cost of one run with the default models of each provider, for 100 new abstracts and 12 papers read in full. The table gives every step.

</Fig>

::: details The estimate for each step

| Step                                | Anthropic |    Google |    OpenAI | OpenRouter |       xAI |
| ----------------------------------- | --------: | --------: | --------: | ---------: | --------: |
| Grading, 3 calls                    |     $0.40 |     $0.30 |     $0.40 |      $0.19 |     $0.28 |
| Ranking, 1 call                     |     $0.33 |     $0.12 |     $0.16 |      $0.08 |     $0.12 |
| Reading, 12 calls                   |     $2.64 |     $0.99 |     $1.32 |      $0.70 |     $1.08 |
| Writing and one correction, 2 calls |     $1.25 |     $0.47 |     $0.62 |      $0.31 |     $0.46 |
| Checking, 4 calls                   |     $0.68 |     $0.51 |     $0.68 |      $0.35 |     $0.52 |
| **Total**                           | **$5.30** | **$2.39** | **$3.19** |  **$1.63** | **$2.47** |

:::

Providers charge by the token (a piece of a word). The estimates use list prices of December 2026 and these assumptions:

- Each paper has 30,000 tokens, and 60 papers are ranked.
- The briefing needs one round of corrections. A second round adds two calls, and a proposed edit to your profile adds one.
- The memory folder has no notes on similar papers yet. Later, these notes make the prompts for writing and checking longer, which can add up to 18 percent.
- Each reply uses its full allowance of 5,000 to 20,000 tokens. Your cost is lower when replies are shorter, and higher when a model reasons for longer than its allowance.

To spend less, read fewer papers, choose a cheaper model for reading, or move a step to your own server. The app's [spending limit](/reference/settings#spending-limit) is \$5 for each run by default, and the list of briefings shows what each run cost. With Anthropic's default models, 12 full reads of long papers can come close to it. The run then reads fewer papers, or stops before it reads when the limit pays for fewer than 10. You can continue it with a higher limit.

## What to know about each provider {#notes}

### Anthropic {#anthropic}

- **Data:** Requests and replies are deleted within 30 days by default ([Anthropic's page](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data)).
- **HTTP 400 on the default models:** The models for ranking, reading, and writing work only when your organization is set to keep data for 30 days. Otherwise choose `claude-opus-5.5` or `claude-sonnet-5.6` for these steps.

### Google {#google}

- **Data:** With billing, Google keeps logs for a limited time to find abuse, and does not use them to improve its products. In the free tier it does use them ([Google's terms](https://ai.google.dev/gemini-api/terms)).
- **Free tier:** Without billing, `gemini-helium` is free up to a daily number of requests, which [AI Studio](https://aistudio.google.com/) shows. One run with 12 full reads sends about 20 requests and can use up the day's allowance. The run then stops, and you can continue it after midnight Pacific time.
- **Older keys:** Google rejects a key that starts with `AIza` and is marked **Unrestricted** in AI Studio. Hover over the mark, click **Add restrictions**, and restrict the key to the Gemini API.
- **Voices:** The same key covers the default voices of [episodes that the app makes](/use/episodes).

### OpenAI {#openai}

- **Data:** OpenAI keeps requests and replies for up to 30 days to find abuse, and does not train on them by default ([OpenAI's page](https://developers.openai.com/api/docs/guides/your-data)).
- **`You exceeded your current quota`** on the first call means that the account has no credit.

### OpenRouter {#openrouter}

- **What it is:** OpenRouter passes each request on to a company that hosts the model you chose. One key reaches models from Meta, DeepSeek, Mistral, Qwen, and others.
- **Data:** OpenRouter and the host both receive the texts. Aparture asks OpenRouter to use only hosts that do not collect user data.
- **Other models:** Name them in `.env.local` as OpenRouter writes them, with commas between names. They then appear in every model menu. Aparture has no price for them before a call, so the spending limit counts only the calls that are finished.

  ```bash
  APARTURE_OPENROUTER_MODELS=qwen/qwen4-max,z-ai/glm-5.4
  ```

### xAI {#xai}

- **Data:** xAI states that it keeps requests and replies for 30 days to look for abuse, and does not train on them without permission.
- **Automatic top-ups:** Leave them off if the balance should limit what you spend.
