# xAI (Grok) API key

Running Aparture with Grok models requires an xAI API key stored in `.env.local`. If you have not chosen a provider yet, start with [Google AI](/getting-started/api-keys-google), because Aparture's default model slots all use Gemini Helium.

Check these properties of the Grok API before you start:

- **Prepaid credit is required:** API usage is billed separately from a Grok subscription, and calls are rejected when the credit balance is empty.
- **xAI offers no small, low-cost model:** For the quick filter and quick summaries, a small Claude or GPT model costs less than `grok-4.3`.
- **Grok does not read PDFs directly:** Aparture converts each paper for it, as described [below](#how-grok-reads-a-paper).

## 1. Sign up and add credit

1. Create an account at [console.x.ai](https://console.x.ai).
2. Open **Billing → API spend management** and purchase credits.

Automatic top-ups are optional. Leave them off if you want the balance to act as a spending limit.

## 2. Create an API key

Create a key on the console's **API Keys** page and copy it. Keys begin with `xai-`.

## 3. Add to `.env.local`

Open `.env.local` in the Aparture repository root and add the key on its own line without quotes or spaces around `=`:

```bash
XAI_API_KEY=xai-your-actual-key-here
```

Restart `npm run dev` if the server is already running so Next.js loads the updated file.

## 4. Verify

1. Open the **Settings** panel and assign a Grok model to at least one slot, such as `grok-4.7` on `pdfModel`.
2. In the Control Panel, run the [API Setup Check](/getting-started/verify-setup#step-0-api-setup-check-free), which looks up the model with your key at no cost.
3. Run the [Minimal API Test](/getting-started/verify-setup) to exercise real requests.

If `XAI_API_KEY` is unset or misspelled, the activity log reports `no API key for xai: set XAI_API_KEY in .env.local and restart the server`.

## 5. Recommended models

| Stage                                         | Model      |
| --------------------------------------------- | ---------- |
| Filter (`filterModel`)                        | `grok-4.3` |
| Scoring (`scoringModel`)                      | `grok-4.7` |
| Review Model (`postProcessingModel`)          | `grok-4.7` |
| PDF analysis (`pdfModel`)                     | `grok-4.7` |
| Briefing (`briefingModel`)                    | `grok-4.7` |
| Quick summaries (`quickSummaryModel`)         | `grok-4.3` |
| Podcast script or outline (`notebookLMModel`) | `grok-4.7` |

xAI recommends `grok-4.7`, its most capable model, for all text work. `grok-4.3` costs less and reasons less by default. Set the Review Model as well, because it stays on `gemini-helium` when you change the other slots.

## 6. Cost estimate

### Per-model pricing

| Model      | Input ($/MTok) | Cached input ($/MTok) | Output ($/MTok) | Context |
| ---------- | -------------: | --------------------: | --------------: | ------- |
| `grok-4.7` |          $2.00 |                 $0.50 |           $6.00 | 500K    |
| `grok-4.3` |          $1.25 |                 $0.20 |           $2.50 | 1M      |

Reasoning tokens are billed as output, and reasoning on `grok-4.7` cannot be turned off. When a prompt reaches 200K tokens, both models bill every token of that request at twice these rates.

### Worked calculation: 100 input papers (Grok lineup)

The reference run fetches 100 papers, scores and reviews 50, and reads 20 in full. With the models recommended above, it costs about **$2.05** before reasoning tokens:

| Stage                       | Model    |       Cost |
| --------------------------- | -------- | ---------: |
| Filter (100 abstracts)      | Grok 4.3 |      $0.09 |
| Scoring (50 abstracts)      | Grok 4.7 |      $0.14 |
| Post-processing (50 papers) | Grok 4.7 |      $0.11 |
| PDF analysis (20 papers)    | Grok 4.7 |      $1.38 |
| Quick summaries (20)        | Grok 4.3 |      $0.07 |
| Briefing synthesis + audit  | Grok 4.7 |      $0.28 |
| **Total**                   |          | **~$2.05** |

The PDF row uses the same planning figure as every other provider, 30,000 input tokens per paper. xAI does not publish how many tokens a page image uses, so the actual figure can differ. After a run, the Download Report card shows the cost of the tokens used.

## How Grok reads a paper

The Grok API treats an attached PDF as a searchable file. The model retrieves passages from it and can miss parts of the paper, and each search is billed. Aparture converts the PDF on your computer and sends the text of every page, with an image of each of the first 40 pages, so that the text, figures, and equations are all in the prompt.

Pages after the 40th are sent as text, which limits the request size for theses and long appendices. Conversion takes about half a second per page, and longer when several papers are read at once.

## Data handling

xAI states that it does not train on API inputs or outputs without explicit permission, and that it keeps requests and responses for 30 days to audit for abuse. Aparture also asks the API not to store responses for later retrieval.

## Next

Once your key is configured and the server is restarted, proceed to [Verify your setup](/getting-started/verify-setup).

---

_Prices and data terms read 2026-12-25 from [docs.grok.com/developers/pricing](https://docs.grok.com/developers/pricing) and [docs.grok.com/console/faq/security](https://docs.grok.com/console/faq/security)._
