# Anthropic (Claude) API key

Running Aparture with Claude models requires an Anthropic API key stored in `.env.local`.

Two properties of Anthropic accounts matter here:

- **One-time starter credit:** New Anthropic accounts receive about $5 of credit without a credit card.
- **Data retention:** The default models for ranking, reading, and writing need an organization with 30-day data retention ([details](#per-model-pricing)).

## 1. Sign up

Open [platform.claude.com](https://platform.claude.com/) and create an account using Google, GitHub, or an email address.

Anthropic requires SMS verification during signup and rejects VoIP numbers such as Google Voice. Because the verified phone number cannot be changed later, register with a number you expect to keep long-term.

## 2. Create an API key

After signing in, navigate to **Settings → API Keys → Create Key**.

Assign the key a descriptive label such as `aparture-local` so you can identify it in usage logs, and optionally set a monthly spend cap ($20–$50 per month is a practical limit for personal daily use).

**Copy the key immediately when it is displayed.** Anthropic displays the full secret key only once at creation time and shows only a masked prefix afterward; if you close the dialog before copying the key, revoke it and generate a new one.

Anthropic API keys begin with `sk-ant-api03-`.

## 3. Add to `.env.local`

Open `.env.local` in the Aparture repository root and add the key on its own line without quotes or spaces around `=`:

```bash
CLAUDE_API_KEY=sk-ant-api03-your-actual-key-here
```

Restart `npm run dev` if the development server is already running so Next.js loads the updated `.env.local` file.

If you have not set `ACCESS_PASSWORD` in `.env.local` yet, follow the instructions on the [install page](/getting-started/install#_3-set-a-local-access-password), because the app requires a password to log in.

## 4. Verify

1. Start or restart `npm run dev` and log in.
2. Open **Settings**, and check that the steps show the models that you want.
3. Click **Check the keys and models, free**. Aparture sends a small request to Anthropic's `count_tokens` endpoint, which checks the key, the model ID, and the form of the request at no cost.

If `CLAUDE_API_KEY` is missing, a run ends at once with a message such as `claude-opus-5.6 needs CLAUDE_API_KEY in .env.local`. If the key is wrong or revoked, the message is the one that Anthropic returns.

## 5. Recommended models

These are the defaults when Anthropic is the provider that Aparture uses:

| Step                  | Model               |
| --------------------- | ------------------- |
| Grading (`grading`)   | `claude-sonnet-5.6` |
| Ranking (`ranking`)   | `claude-opus-5.6`   |
| Reading (`reading`)   | `claude-opus-5.6`   |
| Writing (`writing`)   | `claude-opus-5.6`   |
| Checking (`checking`) | `claude-sonnet-5.6` |
| Podcast, by default   | `claude-opus-5.6`   |

Aparture uses the first provider that has a key, in the order Google, Anthropic, OpenAI, xAI, and OpenRouter. If this is your only key, or the first in that order, every step uses its models without a change. Otherwise, choose the models in **Settings**.

The card for [podcasts](/add-ons/podcast) starts at `gemini-helium`. Choose another model there when you have no Google key.

`claude-sonnet-5.6` for reading costs half as much per token as Opus. `claude-fable-5.2` for writing costs twice as much. If your organization has zero data retention, use `claude-opus-5.5` in place of Opus 5.6.

## 6. Cost estimate

### Per-model pricing

Anthropic bills per million tokens (MTok), with separate rates for input and output. The reasoning of a model counts as output.

List pricing for all Anthropic models in Aparture's registry is shown below:

| Model                                          | Context | Input ($/MTok) | Output ($/MTok) |
| ---------------------------------------------- | ------- | -------------: | --------------: |
| `claude-fable-5.2`†                            | 1M      |             $8 |             $40 |
| `claude-opus-5.6`† (ranking, reading, writing) | 1M      |             $4 |             $20 |
| `claude-sonnet-5.6` (grading, checking)        | 1M      |             $2 |             $10 |
| `claude-haiku-5.5`\*                           | 1M      |          $0.10 |           $0.50 |
| `claude-opus-5.5` (backup)                     | 1M      |             $4 |             $20 |

\* `claude-haiku-5.5` bills at $0.10 / $0.50 per MTok for prompts up to 100K tokens, and at $0.50 / $2.50 per MTok for prompts above 100K tokens.

† `claude-opus-5.6` and `claude-fable-5.2` **require your Anthropic organization's data retention policy to be set to 30 days**; under zero-data-retention settings, every request fails with HTTP 400. Use `claude-opus-5.5` or `claude-sonnet-5.6` in that case.

Aparture uses Anthropic's prompt caching for podcasts, where several calls share the same sources. The calls of a daily run share little text and send no cache request.

A run stops before its spending limit, and [API keys](/getting-started/api-keys#cost) gives planning figures for a whole run.

Consult Anthropic's [models documentation](https://platform.claude.com/docs/en/docs/about-claude/models) and [pricing page](https://claude.com/pricing) for current rates and tier limits.

## 7. Common gotchas

- **Forgetting to restart `npm run dev`:** Stop the server and start it again whenever you edit `.env.local` so Next.js reloads environment variables.
- **Copying only the masked key preview:** Anthropic displays the full key only at creation time; if you missed it, revoke the key and generate a new one.
- **Expired starter credit:** New-account promotional credits typically expire after 14–30 days; check **Settings → Billing → Credit history** in the Anthropic console.
- **Rate limits on Tier 1:** New accounts have low limits on tokens per minute. Aparture waits and tries again. Each model has its own limits, so another model for reading can help.

## Next

Once your key is configured and the server is restarted, proceed to [Verify your setup](/getting-started/verify-setup).

---

_Pricing snapshot taken 2026-12-25 from the model registry. Verify current pricing and tier thresholds at [platform.claude.com/docs](https://platform.claude.com/docs/en/api/overview) and [claude.com/pricing](https://claude.com/pricing)._
