# OpenAI (GPT) API key

Running Aparture with GPT models requires an OpenAI API key stored in `.env.local`.

Before you start, note how OpenAI handles prepaid billing and prompt caching:

- **Prepaid API credit is required:** OpenAI API usage is billed separately from ChatGPT subscriptions and does not include a free trial balance, so every API call returns `429 insufficient_quota` until you add prepaid credit to your organization.
- **Automatic prompt caching:** OpenAI caches repeated prompt prefixes of 1,024 tokens or more automatically without requiring extra configuration.

## 1. Sign up

Open [platform.openai.com/signup](https://platform.openai.com/signup) and create an account using an email address or a Google, Microsoft, or Apple login. OpenAI verifies both your email address and a phone number during onboarding, and you can use `"Personal"` as the organization name.

## 2. Add billing

Configure billing before testing your key so your organization has a positive credit balance:

1. In the OpenAI developer console, open **Settings → Billing**.
2. Add a payment method.
3. Purchase at least $5 in prepaid credit.

Purchasing $5 in credit moves your organization into the Build usage tier (with a $500 monthly limit). You can also configure a monthly budget cap and email alert threshold under your organization's limits page ($10–$25 per month with an alert at 50% is a practical starting setting).

## 3. Create an API key

1. Navigate to [platform.openai.com/api-keys](https://platform.openai.com/api-keys).
2. Click **Create new secret key**.
3. Give the key a descriptive name such as `aparture-local` and keep the default project and permissions.
4. **Copy the key immediately when it appears.** OpenAI displays the full secret key only once; if you close the dialog before copying it, delete the key and create a new one.

Current project keys begin with `sk-proj-` (while legacy user keys begin with `sk-`), and Aparture accepts both formats.

## 4. Add to `.env.local`

Open `.env.local` in the Aparture repository root and add the key on its own line without quotes or spaces around `=`:

```bash
OPENAI_API_KEY=sk-proj-your-actual-key-here
```

Restart `npm run dev` if the server is already running so Next.js loads the updated `.env.local` file.

If you have not set `ACCESS_PASSWORD` in `.env.local` yet, follow the instructions on the [install page](/getting-started/install#_3-set-a-local-access-password), because the app requires a password to log in.

## 5. Verify

1. Start or restart `npm run dev` and log in.
2. Open **Settings**, and check that the steps show the models that you want.
3. Click **Check the keys and models, free**. Aparture looks up each model with your key at no cost. The form of a request is first tested by a run.

If `OPENAI_API_KEY` is missing, a run ends at once with a message such as `gpt-6.2-sol needs OPENAI_API_KEY in .env.local`. A wrong or revoked key returns `401 invalid_api_key`, an account without credit returns `429 insufficient_quota`, and a restricted model returns `model_not_found`.

## 6. Recommended models

These are the defaults when OpenAI is the provider that Aparture uses:

| Step                  | Model         |
| --------------------- | ------------- |
| Grading (`grading`)   | `gpt-6.2-sol` |
| Ranking (`ranking`)   | `gpt-6.2-sol` |
| Reading (`reading`)   | `gpt-6.2-sol` |
| Writing (`writing`)   | `gpt-6.2-sol` |
| Checking (`checking`) | `gpt-6.2-sol` |
| Podcast, by default   | `gpt-6.2-sol` |

Aparture uses the first provider that has a key, in the order Google, Anthropic, OpenAI, xAI, and OpenRouter. If this is your only key, or the first in that order, every step uses its models without a change. Otherwise, choose the models in **Settings**.

The card for [podcasts](/add-ons/podcast) starts at `gemini-helium`. Choose another model there when you have no Google key.

`gpt-6.1-terra` for reading costs half as much per token as `gpt-6.2-sol`. `gpt-6.3-astra` for writing costs four times as much.

## 7. Cost estimate

### Per-model pricing

OpenAI bills per million tokens (MTok) separately for input and output, with reasoning tokens billed at the output rate.

Standard-tier pricing for all OpenAI models in Aparture's registry (for prompts up to 272K tokens) is listed below:

| Model                                  | Input ($/MTok) | Cached input ($/MTok) | Output ($/MTok) |
| -------------------------------------- | -------------: | --------------------: | --------------: |
| `gpt-6.3-astra`                        |          $8.00 |                 $0.40 |          $40.00 |
| `gpt-6.2-sol` (default for every step) |          $2.00 |                 $0.10 |          $10.00 |
| `gpt-6.1-terra`                        |          $1.00 |                 $0.05 |           $5.00 |
| `gpt-6-luna`                           |          $0.10 |                 $0.01 |           $0.50 |

**Automatic prompt caching:** OpenAI automatically caches repeated prompt prefixes of 1,024 tokens or more for 30 minutes after each use, billing cached input tokens at the middle column's rate and cache writes at 1.25 times the input rate. Aparture's cost figures count cached tokens at the full input rate.

A run stops before its spending limit, and [API keys](/getting-started/api-keys#cost) gives planning figures for a whole run.

## 8. Common gotchas

- **Forgetting to restart `npm run dev`:** Restart the development server whenever you edit `.env.local` so Next.js reloads environment variables.
- **`429 insufficient_quota` on the first call:** Your OpenAI organization has no prepaid credit balance; add at least $5 under **Settings → Billing**.
- **`model_not_found` error:** Your organization does not have access to the selected model ID; check available models in the OpenAI dashboard or pick another GPT model in Settings.
- **Trailing whitespace or CRLF in `.env.local`:** Save `.env.local` with LF line endings and no trailing spaces after the key.
- **Checking rate limits:** Inspect your live per-model rate limits in the OpenAI console under **Settings → Organization → Limits**.

## Next

Once your key is configured and the server is restarted, proceed to [Verify your setup](/getting-started/verify-setup).

---

_Pricing snapshot taken 2026-12-25 from the model registry. Verify current pricing at [developers.openai.com/api/docs/pricing](https://developers.openai.com/api/docs/pricing) and live organization limits at [platform.openai.com/settings/organization/limits](https://platform.openai.com/settings/organization/limits)._
