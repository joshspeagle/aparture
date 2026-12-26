# OpenRouter API key

[OpenRouter](https://openrouter.ai) passes each request on to a company that hosts the model you chose. One OpenRouter key therefore reaches models from Meta, DeepSeek, Mistral, Qwen, Moonshot, and many others. If you have not chosen a provider yet, start with [Google AI](/getting-started/api-keys-google), because Aparture's default model slots all use Gemini Helium.

Check these properties before you start:

- **Credit is bought in advance:** OpenRouter charges the hosting company's price for each request. It adds a fee of 5.5% (at least $0.80) when you buy credit with a card.
- **Two companies see each request:** OpenRouter and the host both receive the papers, your research profile, and your notes. Aparture restricts which hosts qualify, as described [below](#data-handling).
- **Aparture has not been compared on these models:** No test of its scoring or briefings on them exists yet. Compare a few runs with your usual models before you rely on them.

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

1. Open the **Settings** panel and assign an OpenRouter model to at least one slot.
2. In the Control Panel, run the [API Setup Check](/getting-started/verify-setup#step-0-api-setup-check-free). It looks up the key and the model at no cost, and reports whether a host of that model can hold replies to a JSON schema.
3. Run the [Minimal API Test](/getting-started/verify-setup) to exercise real requests.

## 5. Recommended models

| Stage                                         | Model                            |
| --------------------------------------------- | -------------------------------- |
| Filter (`filterModel`)                        | `openrouter/meta/muse-ember-1.1` |
| Scoring (`scoringModel`)                      | `openrouter/meta/muse-spark-1.3` |
| Review Model (`postProcessingModel`)          | `openrouter/meta/muse-spark-1.3` |
| PDF analysis (`pdfModel`)                     | `openrouter/meta/muse-spark-1.3` |
| Briefing (`briefingModel`)                    | `openrouter/meta/muse-spark-1.3` |
| Quick summaries (`quickSummaryModel`)         | `openrouter/meta/muse-ember-1.1` |
| Podcast script or outline (`notebookLMModel`) | `openrouter/meta/muse-spark-1.3` |

Meta describes Muse Ember as its model for high-volume work. `openrouter/deepseek/deepseek-v4.1-flash-1214` costs less than Muse Spark and can fill any slot. Set the Review Model as well, because it stays on `gemini-helium` when you change the other slots.

### Other models on OpenRouter

Name any other model in `.env.local`, as OpenRouter writes it, with commas between names:

```bash
APARTURE_OPENROUTER_MODELS=qwen/qwen4-max,z-ai/glm-5.4
```

After a restart, the models appear at the end of every model menu in Settings and on the Podcast card. Two things differ from the models in the table:

- **Text only:** Aparture sends the text of a paper without page images, because it does not know whether the model accepts images. The briefing marks these papers _text only_.
- **No estimate before a run:** The review gates show no projected cost for these models.

## 6. Cost estimate

### Per-model pricing

| Model                                          | Input ($/MTok) | Output ($/MTok) | Context |
| ---------------------------------------------- | -------------: | --------------: | ------- |
| `openrouter/meta/muse-spark-1.3`               |          $1.25 |           $4.25 | 1M      |
| `openrouter/deepseek/deepseek-v4.1-flash-1214` |          $0.15 |           $0.60 | 1M      |
| `openrouter/meta/muse-ember-1.1`               |          $0.07 |           $0.35 | 1M      |

Many companies host DeepSeek V4.1 Flash at different prices. The table gives DeepSeek's own price, which Aparture uses for its estimates. After a run, the Download Report card adds up what OpenRouter charged in each stage.

### Worked calculation: 100 input papers (Muse lineup)

The reference run fetches 100 papers, scores and reviews 50, and reads 20 in full. With the models recommended above, it costs about **$1.23** before reasoning tokens:

| Stage                       | Model          |       Cost |
| --------------------------- | -------------- | ---------: |
| Filter (100 abstracts)      | Muse Ember 1.1 |      $0.01 |
| Scoring (50 abstracts)      | Muse Spark 1.3 |      $0.09 |
| Post-processing (50 papers) | Muse Spark 1.3 |      $0.07 |
| PDF analysis (20 papers)    | Muse Spark 1.3 |      $0.88 |
| Quick summaries (20)        | Muse Ember 1.1 |      $0.01 |
| Briefing synthesis + audit  | Muse Spark 1.3 |      $0.18 |
| **Total**                   |                | **~$1.23** |

With `openrouter/deepseek/deepseek-v4.1-flash-1214` in every slot, the same run costs about $0.17. Reasoning tokens are billed as output. Aparture asks the Muse models for low reasoning effort on the filter and quick summaries, and for high effort on the other stages. DeepSeek V4.1 Flash keeps its own default.

Two things can make the account differ from these figures:

- **Credit set aside:** OpenRouter reserves credit for the longest reply a call may give, which Aparture limits to 64,000 tokens for the models in the table. Models you add yourself have no such limit, so a low balance can stop a stage with HTTP 402 before the credit is used up.
- **Provider keys attached to your OpenRouter account:** Aparture shows what OpenRouter charged. It does not add what the provider bills you directly.

## Data handling

OpenRouter states that it does not log prompts or replies by default. Aparture asks it to use only hosts that do not collect user data, and only hosts that support everything a request needs, including the JSON schema. OpenRouter describes its record of each host's policy as its best knowledge. If no host qualifies, the request fails with a message from OpenRouter, and you can choose another model.

## Next

Once your key is configured and the server is restarted, proceed to [Verify your setup](/getting-started/verify-setup).

---

_Prices, fees, and data terms read 2026-12-25 from [openrouter.ai/docs/faq](https://openrouter.ai/docs/faq), [openrouter.ai/docs/guides/routing/provider-selection](https://openrouter.ai/docs/guides/routing/provider-selection), and the model pages on openrouter.ai._
