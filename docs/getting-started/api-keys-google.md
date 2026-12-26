# Google (Gemini) API key

Running Aparture with Gemini models requires a Google AI Studio API key stored in `.env.local`. One key covers every step of a run and Google's voices for podcasts.

Before you start, note how Google's free tier and API key restrictions work:

- **A normal run needs billing:** Gemini Helium has a free tier, with a daily request limit that one run can use up (see [Free tier](#free-tier)).
- **API restriction required on older standard keys:** The Gemini API rejects unrestricted legacy `AIza...` keys, whereas new auth keys created in AI Studio work immediately as issued (see §2 if you are reusing an older key).

## 1. Sign up

Open [aistudio.google.com/apikey](https://aistudio.google.com/apikey) and sign in with a Google account. No credit card is required to use the free tier.

## 2. Create an API key

1. Sign in to Google AI Studio and accept the terms of service on your first visit.
2. Click **Create API key**.
3. Select an existing Google Cloud project or let AI Studio create a new one (projects without a linked billing account remain on the free tier).
4. Copy the generated key.

Since 2026-05-28, AI Studio issues **auth keys** bound to a Google Cloud service account, which work with Aparture immediately without additional configuration.

Keys created prior to that change are **standard keys** (prefixed with `AIza`). Because the Gemini API rejects requests from unrestricted standard keys, any key labeled **Unrestricted** in AI Studio must be restricted to the Gemini API:

1. Open the API keys page in Google AI Studio.
2. Hover over the **Unrestricted** label on your key and click **Add restrictions**.
3. Select **Restrict to Gemini API only**.
4. Click **Restrict key**.

Updating key restrictions requires the `apikeys.keys.update` IAM permission (included in the API Keys Admin and Editor roles); if your account cannot modify the existing key, create a new key instead.

Paste your key into `.env.local` exactly as AI Studio displays it.

## 3. Add to `.env.local`

Open `.env.local` in the Aparture repository root and add the key under `GOOGLE_AI_API_KEY` without quotes or spaces around `=`:

```bash
GOOGLE_AI_API_KEY=your-gemini-api-key
```

The environment variable name is `GOOGLE_AI_API_KEY` (not `GEMINI_API_KEY` or `GOOGLE_API_KEY`). Restart `npm run dev` if the server is already running so Next.js loads the updated file.

If you have not set `ACCESS_PASSWORD` in `.env.local` yet, follow the instructions on the [install page](/getting-started/install#_3-set-a-local-access-password), because the app requires a password to log in.

## 4. Verify

1. Start or restart `npm run dev` and log in.
2. Open **Settings**, and check that the steps show the models that you want.
3. Click **Check the keys and models, free**. Aparture calls the Gemini API's free `countTokens` endpoint, which checks the key and the model.

If `GOOGLE_AI_API_KEY` is missing, a run ends at once with a message such as `gemini-helium needs GOOGLE_AI_API_KEY in .env.local`. If the key is wrong, revoked, or unrestricted, the message is the one that Google returns.

## 5. Recommended models

Google comes first in the order of providers, so these are the defaults whenever a Google key is set:

| Step                  | Model           |
| --------------------- | --------------- |
| Grading (`grading`)   | `gemini-helium` |
| Ranking (`ranking`)   | `gemini-helium` |
| Reading (`reading`)   | `gemini-helium` |
| Writing (`writing`)   | `gemini-helium` |
| Checking (`checking`) | `gemini-helium` |
| Podcast, by default   | `gemini-helium` |

`gemini-4-neon` reasons more deeply at twice the price per token and needs a paid project. Writing is a good step to try it on, because it takes few calls. Settings also lists two backups. Use `gemini-4-hydrogen` if Helium is unavailable, and `gemini-4-carbon` if Neon is.

## 6. Cost estimate

### Per-model pricing

Gemini models bill per million tokens (MTok) separately for input and output. Google bills thinking tokens at the output rate, and Aparture counts them in the cost of a run.

Paid-tier pricing for all Gemini models in Aparture's registry is listed below:

| Model                                    | Input ($/MTok) | Output ($/MTok) | Free tier  |
| ---------------------------------------- | -------------: | --------------: | ---------- |
| `gemini-4-neon`                          |          $3.00 |          $15.00 | No         |
| `gemini-helium` (default for every step) |          $1.50 |           $7.50 | Low limits |
| `gemini-4-carbon` (backup)               |          $4.00 |          $20.00 | No         |
| `gemini-4-hydrogen` (backup)             |          $1.50 |           $7.50 | Low limits |

**Implicit caching:** Google applies automatic prefix caching for prompts above 4,096 tokens. Aparture turns it off because Google bills cache writes on these models at 1.25 times the input price from 2027-01-12.

A run stops before its spending limit, and [API keys](/getting-started/api-keys#cost) gives planning figures for a whole run.

### Free tier

On a Google Cloud project without a linked billing account, Gemini Helium runs at zero cost within these limits:

- **Daily request limit:** Google limits requests per day for each model and project. It shows the limit in your [AI Studio](https://aistudio.google.com/) dashboard and does not publish it. Free accounts reported about 20 requests per day and 5 per minute for Helium in December 2026.
- **What a run sends:** With about 100 abstracts and 12 full reads, a run sends around 20 requests: 3 for grading, 1 for ranking, 12 for reading, 1 for the briefing, 2 for its checks, and up to 3 for corrections and a proposed change.
- **When the limit is reached:** Google answers with HTTP 429. Aparture waits out the per-minute limit and retries. The daily limit [stops the run](/reference/troubleshooting#exhausted-quotas), and you can go on with it after the limit resets at midnight Pacific time.
- **Data-usage policy:** Google uses free-tier prompts and responses to improve its products, whereas paid-tier traffic is excluded; link a billing account if your research profile contains private notes.

## 7. When to add billing

Link a Cloud Billing account to your Google Cloud project before you run Aparture every day. Billing also covers these cases:

- You want to run `gemini-4-neon` or `gemini-4-carbon`, which are available only on paid tiers.
- You want your prompts and profile excluded from Google's product-improvement training pipeline.
- You make podcasts with Google's voices often, because speech requests have daily limits too.

### Upgrading to Tier 1

To move from the free tier to paid Tier 1, link a Cloud Billing account to your project and make a prepayment of at least $5 following Google's [billing documentation](https://ai.google.dev/gemini-api/docs/billing).

Google enforces monthly spend caps by billing tier ($250/month on Tier 1 and $2,000/month on Tier 2, which unlocks after $100 in cumulative spend and three days since the initial payment), and you can also configure a project-level spend limit in AI Studio.

## 8. Common gotchas

- **Forgetting to restart `npm run dev`:** Restart the development server whenever you edit `.env.local` so Next.js reloads environment variables.
- **Misspelled environment variable name:** The variable must be named `GOOGLE_AI_API_KEY` (not `GEMINI_API_KEY` or `GOOGLE_API_KEY`).
- **All Google calls fail on an older `AIza...` key:** Restrict the legacy standard key to the Gemini API in AI Studio (§2) or generate a new key.
- **`gemini-4-neon` or `gemini-4-carbon` fails on a free project:** Both need a paid billing tier. Choose `gemini-helium` in Settings, or enable billing.
- **A run on a free project stops with a quota message:** It reached the [free tier's limits](#free-tier). Go on with the run the next day, or link a billing account.

## Next

Once your key is configured and the server is restarted, proceed to [Verify your setup](/getting-started/verify-setup).

---

_Pricing snapshot taken 2026-12-25 from the model registry. Verify current pricing at [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing), API key rules at [ai.google.dev/gemini-api/docs/api-key](https://ai.google.dev/gemini-api/docs/api-key), and project rate limits at [aistudio.google.com](https://aistudio.google.com/)._
