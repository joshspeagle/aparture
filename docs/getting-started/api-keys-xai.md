# xAI (Grok) API key

Running Aparture with Grok models requires an xAI API key stored in `.env.local`.

Check these properties of the Grok API before you start:

- **Prepaid credit is required:** API usage is billed separately from a Grok subscription, and calls are rejected when the credit balance is empty.
- **xAI offers no small, low-cost model:** `grok-4.3` is the cheaper of its two models here.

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

1. Start or restart `npm run dev` and log in.
2. Open **Settings**, and check that the steps show the models that you want.
3. Click **Check the keys and models, free**. Aparture looks up each model with your key at no cost. The form of a request is first tested by a run.

If `XAI_API_KEY` is missing, a run ends at once with a message such as `grok-4.7 needs XAI_API_KEY in .env.local`.

## 5. Recommended models

These are the defaults when xAI is the provider that Aparture uses:

| Step                  | Model      |
| --------------------- | ---------- |
| Grading (`grading`)   | `grok-4.7` |
| Ranking (`ranking`)   | `grok-4.7` |
| Reading (`reading`)   | `grok-4.7` |
| Writing (`writing`)   | `grok-4.7` |
| Checking (`checking`) | `grok-4.7` |
| Podcast, by default   | `grok-4.7` |

Aparture uses the first provider that has a key, in the order Google, Anthropic, OpenAI, xAI, and OpenRouter. If this is your only key, or the first in that order, every step uses its models without a change. Otherwise, choose the models in **Settings**.

The card for [podcasts](/add-ons/podcast) starts at `gemini-helium`. Choose another model there when you have no Google key.

xAI recommends `grok-4.7`, its most capable model, for all text work. `grok-4.3` costs less and reasons less by default.

## 6. Cost estimate

### Per-model pricing

| Model      | Input ($/MTok) | Cached input ($/MTok) | Output ($/MTok) | Context |
| ---------- | -------------: | --------------------: | --------------: | ------- |
| `grok-4.7` |          $2.00 |                 $0.50 |           $6.00 | 500K    |
| `grok-4.3` |          $1.25 |                 $0.20 |           $2.50 | 1M      |

Reasoning tokens are billed as output, and reasoning on `grok-4.7` cannot be turned off. When a prompt reaches 200K tokens, both models bill every token of that request at twice these rates.

A run stops before its spending limit, and [API keys](/getting-started/api-keys#cost) gives planning figures for a whole run.

## Data handling

xAI states that it does not train on API inputs or outputs without explicit permission, and that it keeps requests and responses for 30 days to audit for abuse. Aparture also asks the API not to store responses for later retrieval.

## Next

Once your key is configured and the server is restarted, proceed to [Verify your setup](/getting-started/verify-setup).

---

_Prices and data terms read 2026-12-25 from [docs.grok.com/developers/pricing](https://docs.grok.com/developers/pricing) and [docs.grok.com/console/faq/security](https://docs.grok.com/console/faq/security)._
