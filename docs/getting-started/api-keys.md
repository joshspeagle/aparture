# API keys

Aparture routes LLM requests through Anthropic ([Claude](https://claude.com)), OpenAI ([GPT](https://chatgpt.com)), Google ([Gemini](https://gemini.google.com)), xAI ([Grok](https://grok.com)), or [OpenRouter](https://openrouter.ai), which reaches the models of many other companies. It can also use a model on [your own server](/getting-started/local-models). You need at least one of these to run the app or the command line. You can add more keys later and use different providers for different steps.

## TL;DR

Choose one provider to get started. If you do not have an existing preference, **start with Google AI**. One key is enough for every step and for podcasts. Turn billing on for daily runs, because a single run can use up the free tier's limit for the day.

## Pick a provider

The providers differ in price, in how you pay, and in how you set up an account.

<div class="landing-cards">

<a class="landing-card" href="/aparture/getting-started/api-keys-anthropic.html">
  <h3>Anthropic Claude</h3>
  <p>New accounts receive a one-time ~$5 starter credit. The defaults use Claude Sonnet for grading and checking, and Claude Opus for the other steps.</p>
</a>

<a class="landing-card" href="/aparture/getting-started/api-keys-google.html">
  <h3>Google Gemini</h3>
  <p>One key covers every step and the podcast voices. Daily runs need a paid billing account, because the free tier's limits are too low. Older unrestricted keys must be restricted to the Gemini API.</p>
</a>

<a class="landing-card" href="/aparture/getting-started/api-keys-openai.html">
  <h3>OpenAI GPT</h3>
  <p>API calls require prepaid credit, from $5. OpenAI caches repeated prompt prefixes automatically.</p>
</a>

<a class="landing-card" href="/aparture/getting-started/api-keys-xai.html">
  <h3>xAI Grok</h3>
  <p>API calls require prepaid credit. xAI has no small, low-cost model.</p>
</a>

<a class="landing-card" href="/aparture/getting-started/api-keys-openrouter.html">
  <h3>OpenRouter</h3>
  <p>One prepaid key reaches models from Meta, DeepSeek, Mistral, Qwen, and others. OpenRouter and the company that hosts the model both receive your requests. Aparture has not been compared on these models.</p>
</a>

<a class="landing-card" href="/aparture/getting-started/local-models.html">
  <h3>Your own server</h3>
  <p>Aparture can use a model that runs on your computer with Ollama, LM Studio, or vLLM. Writing a briefing on 12 papers needs a context of about 80,000 tokens.</p>
</a>

</div>

## After you get your key

Once you have generated an API key from your chosen provider, complete these steps in Aparture:

1. Open `.env.local` in the repository root and confirm that `ACCESS_PASSWORD` is set (see the [install page](/getting-started/install#_3-set-a-local-access-password) if you have not set a password yet).
2. Add your API key under the corresponding environment variable name:
   - `CLAUDE_API_KEY=sk-ant-api03-...` for Anthropic
   - `GOOGLE_AI_API_KEY=...` for Google (pasted exactly as shown in Google AI Studio)
   - `OPENAI_API_KEY=sk-proj-...` for OpenAI
   - `XAI_API_KEY=xai-...` for xAI
   - `OPENROUTER_API_KEY=sk-or-...` for OpenRouter
3. Restart `npm run dev` if the server is already running, because Next.js loads `.env.local` at startup.
4. Open **Settings** in the app and click **Check the keys and models, free** ([Verify your setup](/getting-started/verify-setup)).

Every step uses a model of the first provider that has a key, in the order Google, Anthropic, OpenAI, xAI, and OpenRouter. With one key, there is nothing to change. To use other models, choose them in Settings ([Model selection](/concepts/model-selection)).

## What a run costs {#cost}

A run never sends a call that could pass its spending limit, which is \$5 unless you change it. The largest part goes into reading, because each chosen paper takes one call with its whole text.

This table gives planning figures for one run with the default models, by the rules that the spending limit uses. It assumes 100 new abstracts, 12 papers read in full at 30,000 tokens each, a ranking of 60 papers, one round of corrections, and no notes on earlier papers. Every reply is counted at its full allowance of 5,000 to 20,000 tokens, so shorter replies cost less. A reply with long reasoning can exceed its allowance.

| Step                                |    Google | Anthropic |    OpenAI |       xAI | OpenRouter |
| ----------------------------------- | --------: | --------: | --------: | --------: | ---------: |
| Grading, 3 calls                    |     $0.30 |     $0.40 |     $0.40 |     $0.28 |      $0.19 |
| Ranking, 1 call                     |     $0.12 |     $0.33 |     $0.16 |     $0.12 |      $0.08 |
| Reading, 12 calls                   |     $0.99 |     $2.64 |     $1.32 |     $1.08 |      $0.70 |
| Writing and one correction, 2 calls |     $0.47 |     $1.25 |     $0.62 |     $0.46 |      $0.31 |
| Checking, 2 calls                   |     $0.25 |     $0.33 |     $0.33 |     $0.25 |      $0.17 |
| **Total**                           | **$2.13** | **$4.95** | **$2.84** | **$2.20** |  **$1.46** |

The figures use list prices read on 2026-12-25. OpenRouter also adds a fee when you buy credit.

To spend less, lower **Papers to read in full, at most** or choose a cheaper model for reading. The actual cost of a run is in `run.json` in its folder under `reports/runs`, as `spent`, and `usage.json` beside it holds the tokens of every call.

## Can I run completely free?

Only with a model on [your own server](/getting-started/local-models). Google's free tier covers Gemini Helium, and two things speak against it for daily use:

1. **Requests per day:** A run with 12 full reads and about 100 abstracts sends around 20 requests. Google shows the limit for your project in the [AI Studio dashboard](https://aistudio.google.com/) and does not publish it. Free accounts reported about 20 requests per day for Helium in December 2026.
2. **Data use:** Google uses free-tier prompts and responses to improve its products. Paid-tier requests are excluded from model training.

Moving to a paid key takes a \$5 prepayment, as described on the [Google setup page](/getting-started/api-keys-google#upgrading-to-tier-1). The [agent skill](/add-ons/agent-skill) runs inside a chat or coding product and needs no API key.

## Reference: provider table

Use the table below to look up key prefixes, environment variable names, and console URLs:

|                             | Anthropic (Claude)                                  | Google (Gemini)                                                         | OpenAI (GPT)                                              | xAI (Grok)                           | OpenRouter                             |
| --------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------ | -------------------------------------- |
| **Free tier**               | ~$5 starter credit, one-time                        | Limits too low for a normal run                                         | No free credit                                            | None listed                          | None used here                         |
| **Billing to start**        | Not required for starter credit                     | Needed for a normal run; $5 to start                                    | Prepaid credit; $5 to start                               | Prepaid credit                       | Prepaid credit, plus a 5.5% fee        |
| **Key format**              | `sk-ant-api03-...`                                  | `AIza...` for standard keys, which must be restricted to the Gemini API | `sk-proj-...`                                             | `xai-...`                            | `sk-or-...`                            |
| **Env var in `.env.local`** | `CLAUDE_API_KEY`                                    | `GOOGLE_AI_API_KEY`                                                     | `OPENAI_API_KEY`                                          | `XAI_API_KEY`                        | `OPENROUTER_API_KEY`                   |
| **Prompt caching**          | For podcasts                                        | Turned off (Google bills cache writes from 2027-01-12)                  | Automatic                                                 | Automatic                            | Depends on the host                    |
| **Signup page**             | [platform.claude.com](https://platform.claude.com/) | [aistudio.google.com/apikey](https://aistudio.google.com/apikey)        | [platform.openai.com](https://platform.openai.com/signup) | [console.x.ai](https://console.x.ai) | [openrouter.ai](https://openrouter.ai) |

## Next

Once you have added your key to `.env.local` and restarted `npm run dev`, continue to [Verify your setup](/getting-started/verify-setup).

---

_Pricing snapshot taken 2026-12-25 from the model registry (`utils/models.js`). Provider pricing, free-tier policies, and rate-limit tiers evolve over time; check [platform.claude.com/docs](https://platform.claude.com/docs/en/docs/about-claude/models), [developers.openai.com/api/docs](https://developers.openai.com/api/docs/pricing), [aistudio.google.com/docs/pricing](https://aistudio.google.com/docs/pricing), [docs.grok.com/developers/pricing](https://docs.grok.com/developers/pricing), and [openrouter.ai/models](https://openrouter.ai/models) before running large volumes._
