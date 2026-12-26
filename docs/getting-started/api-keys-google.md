# Google (Gemini) API key

Running Aparture with Gemini models requires a Google AI Studio API key stored in `.env.local`. Google is the simplest provider to start with because every default model slot uses Gemini Helium, so one key covers the whole pipeline.

Before you start, note how Google's free tier and API key restrictions work:

- **A normal run needs billing:** Gemini Helium has a free tier, with a daily request limit lower than a normal run needs (see [Free tier](#free-tier)).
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

If you have not set `ACCESS_PASSWORD` in `.env.local` yet, follow the instructions on the [install page](/getting-started/install#_3-set-a-local-access-password), because the web UI requires a password to log in.

## 4. Verify

Because Aparture's default model slots all use Google Gemini models, you can verify your setup immediately after restarting the server:

1. Start or restart `npm run dev` and log in to the web UI.
2. On the **Pipeline** page, expand **System Tests** and run the [API Setup Check](/getting-started/verify-setup#step-0-api-setup-check-free), which calls the Gemini API's free `countTokens` endpoint for each configured model to verify your key and model access before spending any tokens.
3. Run the Dry Run followed by the [Minimal API Test](/getting-started/verify-setup).

On a paid project using the default models, the five-paper test costs roughly $0.45 at list pricing. On a free-tier project it costs $0, but the test uses most of a day's requests, so the briefing step can fail with `google: You exceeded your current quota` (see [Free tier](#free-tier)).

If `GOOGLE_AI_API_KEY` is unset or misspelled in `.env.local`, the activity log reports `no API key for google: set GOOGLE_AI_API_KEY in .env.local and restart the server`. If the key is malformed, revoked, or unrestricted, the log displays Google's error message directly.

## 5. Recommended models

You can configure each stage's model independently in Settings (see [Model selection](/concepts/model-selection)). For an all-Google configuration, Aparture's built-in defaults already match the recommended lineup:

| Stage                                         | Model           |
| --------------------------------------------- | --------------- |
| Filter (`filterModel`)                        | `gemini-helium` |
| Scoring (`scoringModel`)                      | `gemini-helium` |
| Post-processing (`postProcessingModel`)       | `gemini-helium` |
| PDF analysis (`pdfModel`)                     | `gemini-helium` |
| Briefing (`briefingModel`)                    | `gemini-helium` |
| Quick summary (`quickSummaryModel`)           | `gemini-helium` |
| Podcast script or outline (`notebookLMModel`) | `gemini-helium` |

You can also adjust the default lineup for stronger reasoning or lower cost:

- **Stronger synthesis (`gemini-4-neon`):** Assigning Neon to `briefingModel` brings the 100-paper reference run below from ~$1.85 to ~$2.09. Assigning it to `pdfModel` as well brings the run to ~$3.21. Neon costs twice as much as Helium per token and requires a paid project.
- **Lower cost:** If you also have an Anthropic or OpenAI key, assigning `claude-haiku-5.5` or `gpt-6-luna` to `filterModel` and `quickSummaryModel` brings the reference run to ~$1.61.

Settings also lists two backups. Use `gemini-4-hydrogen` if Helium is unavailable, and `gemini-4-carbon` if Neon is.

## 6. Cost estimate

### Per-model pricing

Gemini models bill per million tokens (MTok) separately for input and output. Google bills thinking tokens (`thoughtsTokenCount`) at the output rate, so Aparture includes them in its usage accounting. On the quick filter and the quick summaries, Aparture asks for each model's lowest thinking level to keep that cost down.

Paid-tier pricing for all Gemini models in Aparture's registry is listed below:

| Model                                    | Input ($/MTok) | Output ($/MTok) | Free tier  |
| ---------------------------------------- | -------------: | --------------: | ---------- |
| `gemini-4-neon`                          |          $3.00 |          $15.00 | No         |
| `gemini-helium` (default for every slot) |          $1.50 |           $7.50 | Low limits |
| `gemini-4-carbon` (backup)               |          $4.00 |          $20.00 | No         |
| `gemini-4-hydrogen` (backup)             |          $1.50 |           $7.50 | Low limits |

When Google publishes a promotional price with an end date, Aparture's cost estimator applies it until that date and reverts to the list price afterward.

Saved configurations that use a removed Gemini model, including every Flash and Flash-Lite model, move automatically to its replacement on startup; see [the list of removed models](/concepts/model-selection#models-removed-from-the-registry).

**Implicit caching:** Google applies automatic prefix caching for prompts above 4,096 tokens. Aparture turns it off because Google bills cache writes on these models at 1.25 times the input price from 2027-01-12. The planning tables below report uncached list prices.

### Worked calculation: 100 input papers (default lineup, paid tier)

In this reference scenario, 100 papers are fetched, 50 pass the filter for scoring and post-processing, and 20 undergo full-PDF analysis (below the default cap of 30). Every stage uses Gemini Helium. Token counts reflect the application's planning estimates prior to thinking tokens:

| Stage                       | Input tokens | Output tokens | Cost at list price                 |
| --------------------------- | ------------ | ------------- | ---------------------------------- |
| Filter (100 abstracts)      | ~50,000      | ~10,000       | 50k × $1.50 + 10k × $7.50 = $0.15  |
| Scoring (50 abstracts)      | ~40,000      | ~10,000       | 40k × $1.50 + 10k × $7.50 = $0.14  |
| Post-processing (50 papers) | ~35,000      | ~6,000        | 35k × $1.50 + 6k × $7.50 = $0.10   |
| PDF analysis (20 papers)    | ~600,000     | ~30,000       | 600k × $1.50 + 30k × $7.50 = $1.13 |
| Quick summaries (20)        | ~40,000      | ~6,000        | 40k × $1.50 + 6k × $7.50 = $0.11   |
| Briefing synthesis + audit  | ~108,000     | ~10,000       | 108k × $1.50 + 10k × $7.50 = $0.24 |
| **Total, list price**       |              |               | **~$1.85**                         |

Individual rows are rounded to the nearest cent, while totals are summed prior to rounding. After a run completes, the Download Report card displays the exact token count and cost including thinking tokens.

### Scaling to other input volumes

Filtering and abstract scoring scale linearly with harvested paper volume, while Stage 4 PDF analysis is bounded by the default cap of 30 papers:

- **50 papers in** (10 PDFs): ~$0.96 at list price.
- **100 papers in** (20 PDFs): ~$1.85 at list price (the reference calculation above).
- **250 papers in** (30 PDFs, capped): ~$2.98 at list price, where PDF analysis plateaus at 30 papers while filtering and scoring scale with input volume.

### Free tier

On a Google Cloud project without a linked billing account, Gemini Helium runs at zero cost within these limits:

- **Daily request limit:** Google limits requests per day for each model and project. It shows the limit in your [AI Studio](https://aistudio.google.com/) dashboard and does not publish it. Free accounts reported about 20 requests per day and 5 per minute for Helium in December 2026.
- **What a run sends:** The five-paper Minimal API Test sends about 18 requests, or more if a check fails and a stage repeats. The 100-paper reference run above sends about 100: 34 for the filter, 17 for scoring, 10 for post-processing, 20 for PDFs, 20 for quick summaries, and 3 or more for the briefing.
- **When the limit is reached:** Google answers with HTTP 429. Aparture waits out the per-minute limit and retries. The daily limit [stops the stage](/reference/troubleshooting#exhausted-quotas), and a run that reaches it usually ends without a briefing. The daily limit resets at midnight Pacific time.
- **Data-usage policy:** Google uses free-tier prompts and responses to improve its products, whereas paid-tier traffic is excluded; link a billing account if your research profile contains private notes.

## 7. When to add billing

Link a Cloud Billing account to your Google Cloud project before your first full run. Billing also covers these cases:

- You want to run `gemini-4-neon` or `gemini-4-carbon`, which are available only on paid tiers.
- You want your prompts and profile excluded from Google's product-improvement training pipeline.
- You want higher rate limits so you can increase Stage 4 PDF concurrency.

### Upgrading to Tier 1

To move from the free tier to paid Tier 1, link a Cloud Billing account to your project and make a prepayment of at least $5 following Google's [billing documentation](https://ai.google.dev/gemini-api/docs/billing).

Google enforces monthly spend caps by billing tier ($250/month on Tier 1 and $2,000/month on Tier 2, which unlocks after $100 in cumulative spend and three days since the initial payment), and you can also configure a project-level spend limit in AI Studio. At Aparture's default settings, a daily 250-paper run costs roughly $89/month at full list price, fitting comfortably within Tier 1.

## 8. Common gotchas

- **Forgetting to restart `npm run dev`:** Restart the development server whenever you edit `.env.local` so Next.js reloads environment variables.
- **Misspelled environment variable name:** The variable must be named `GOOGLE_AI_API_KEY` (not `GEMINI_API_KEY` or `GOOGLE_API_KEY`).
- **All Google calls fail on an older `AIza...` key:** Restrict the legacy standard key to the Gemini API in AI Studio (§2) or generate a new key.
- **`gemini-4-neon` or `gemini-4-carbon` fails on a free project:** Both require a paid billing tier; switch the slot back to `gemini-helium` or enable billing.
- **A free project finishes without a briefing:** The run reached the [free tier's limits](#free-tier). Link a billing account.
- **Speeding up PDF analysis on paid tiers:** Paid Tier 1 quotas support higher concurrency than the default of 3 parallel PDF calls; raise **Parallel PDF Calls** in Settings to 5–8 ([tuning the pipeline](/using/tuning-the-pipeline#parallel-pdf-calls)).

## Next

Once your key is configured and the server is restarted, proceed to [Verify your setup](/getting-started/verify-setup).

---

_Pricing snapshot taken 2026-12-25 from the model registry. Verify current pricing at [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing), API key rules at [ai.google.dev/gemini-api/docs/api-key](https://ai.google.dev/gemini-api/docs/api-key), and project rate limits at [aistudio.google.com](https://aistudio.google.com/)._
