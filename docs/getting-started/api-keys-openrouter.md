# OpenRouter API key

[OpenRouter](https://openrouter.ai) passes each request on to a company that hosts the model you chose. One OpenRouter key therefore reaches models from Meta, DeepSeek, Mistral, Qwen, Moonshot, and many others.

Check these properties before you start:

- **Credit is bought in advance:** OpenRouter charges the hosting company's price for each request. It adds a fee of 5.5% (at least $0.80) when you buy credit with a card.
- **Two companies see each request:** OpenRouter and the host both receive the papers, your research profile, and your notes. Aparture restricts which hosts qualify, as described [below](#data-handling).
- **Aparture has not been compared on these models:** No test of its grades or briefings on them exists yet. Compare a few runs with your usual models before you rely on them.

## 1. Sign up and add credit

1. Create an account at [openrouter.ai](https://openrouter.ai).
2. Buy credit on the account's **Credits** page.

## 2. Create an API key

Create a key on the account's **Keys** page and copy it. Keys begin with `sk-or-`. You can give the key a spending limit there.

## 3. Add to `.env.local`

Open `.env.local` in the Aparture repository root and add the key on its own line without quotes or spaces around `=`:

```bash
OPENROUTER_API_KEY=sk-or-your-actual-key-here
```

Restart `npm run dev` if the server is already running so Next.js loads the updated file.

## 4. Verify

1. Start or restart `npm run dev` and log in.
2. Open **Settings**, and check that the steps show the models that you want.
3. Click **Check the keys and models, free**. Aparture looks up the key and the models at no cost, and reports whether a host of each model can hold replies to a JSON schema.

## 5. Recommended models

These are the defaults when OpenRouter is the provider that Aparture uses:

| Step                  | Model                            |
| --------------------- | -------------------------------- |
| Grading (`grading`)   | `openrouter/meta/muse-spark-1.3` |
| Ranking (`ranking`)   | `openrouter/meta/muse-spark-1.3` |
| Reading (`reading`)   | `openrouter/meta/muse-spark-1.3` |
| Writing (`writing`)   | `openrouter/meta/muse-spark-1.3` |
| Checking (`checking`) | `openrouter/meta/muse-spark-1.3` |
| Podcast, by default   | `openrouter/meta/muse-spark-1.3` |

Aparture uses the first provider that has a key, in the order Google, Anthropic, OpenAI, xAI, and OpenRouter. If this is your only key, or the first in that order, every step uses its models without a change. Otherwise, choose the models in **Settings**.

The card for [podcasts](/add-ons/podcast) starts at `gemini-helium`. Choose another model there when you have no Google key.

`openrouter/deepseek/deepseek-v4.1-flash-1214` costs less than Muse Spark and can take any step. Meta describes `openrouter/meta/muse-ember-1.1` as its model for high-volume work, which fits grading.

### Other models on OpenRouter

Name any other model in `.env.local`, as OpenRouter writes it, with commas between names:

```bash
APARTURE_OPENROUTER_MODELS=qwen/qwen4-max,z-ai/glm-5.4
```

After a restart, the models appear at the end of every model menu in Settings and on the Podcast card.

Aparture has no price for these models before a call. The spending limit counts what OpenRouter charged for the calls that are finished, and it cannot hold back a call that would pass the limit.

## 6. Cost estimate

### Per-model pricing

| Model                                          | Input ($/MTok) | Output ($/MTok) | Context |
| ---------------------------------------------- | -------------: | --------------: | ------- |
| `openrouter/meta/muse-spark-1.3`               |          $1.25 |           $4.25 | 1M      |
| `openrouter/deepseek/deepseek-v4.1-flash-1214` |          $0.15 |           $0.60 | 1M      |
| `openrouter/meta/muse-ember-1.1`               |          $0.07 |           $0.35 | 1M      |

Many companies host DeepSeek V4.1 Flash at different prices. The table gives DeepSeek's own price, which Aparture uses to estimate a call before it is sent. After the call, Aparture counts what OpenRouter charged.

A run stops before its spending limit, and [API keys](/getting-started/api-keys#cost) gives planning figures for a whole run.

Reasoning tokens are billed as output. Aparture asks the Muse models for high reasoning effort. DeepSeek V4.1 Flash keeps its own default.

Two things can make your account differ from what Aparture counts:

- **Credit set aside:** OpenRouter reserves credit for the longest reply a call may give, which Aparture limits to 64,000 tokens for the models in the table. Models you add yourself have no such limit, so a low balance can stop a run with HTTP 402 before the credit is used up.
- **Provider keys attached to your OpenRouter account:** Aparture counts what OpenRouter charged. It does not add what the provider bills you directly.

## Data handling

OpenRouter states that it does not log prompts or replies by default. Aparture asks it to use only hosts that do not collect user data, and only hosts that support everything a request needs, including the JSON schema. OpenRouter describes its record of each host's policy as its best knowledge. If no host qualifies, the request fails with a message from OpenRouter, and you can choose another model.

## Next

Once your key is configured and the server is restarted, proceed to [Verify your setup](/getting-started/verify-setup).

---

_Prices, fees, and data terms read 2026-12-25 from [openrouter.ai/docs/faq](https://openrouter.ai/docs/faq), [openrouter.ai/docs/guides/routing/provider-selection](https://openrouter.ai/docs/guides/routing/provider-selection), and the model pages on openrouter.ai._
