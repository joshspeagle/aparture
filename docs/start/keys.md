# API keys and costs

The app and the command line need the key of one model provider, or [your own model server](/start/own-server). The [skill](/start/skill) needs neither.

If you have no preference, start with Google. One key covers every step of a run and the voices for podcasts.

## Add a key {#add-a-key}

1. Create a key with one of the providers [below](#google).
2. Paste it into `.env.local`, without spaces around `=`.
3. In <span class="ui-action">Settings</span>, click <span class="ui-action">Check the keys and models, free</span>.

Every step of a run uses a model of the first provider that has a key, in the order Google, Anthropic, OpenAI, xAI, and OpenRouter. You can choose [another model for each step](/details/settings#models), also from different providers.

## What a run costs {#cost}

Reading costs the most, because each chosen paper takes one call with its whole text.

<Fig name="cost" alt="A bar for each provider shows the planned cost of one run, divided into reading, writing, and the steps of grading, ranking and checking. The totals are 4.95 dollars for Anthropic, 2.84 for OpenAI, 2.20 for xAI, 2.13 for Google and 1.45 for OpenRouter.">

The planned cost of one run with the default models of each provider, for 100 new abstracts and 12 papers read in full. The table gives every step.

</Fig>

| Step                                |    Google | Anthropic |    OpenAI |       xAI | OpenRouter |
| ----------------------------------- | --------: | --------: | --------: | --------: | ---------: |
| Grading, 3 calls                    |     $0.30 |     $0.40 |     $0.40 |     $0.28 |      $0.19 |
| Ranking, 1 call                     |     $0.12 |     $0.33 |     $0.16 |     $0.12 |      $0.08 |
| Reading, 12 calls                   |     $0.99 |     $2.64 |     $1.32 |     $1.08 |      $0.70 |
| Writing and one correction, 2 calls |     $0.47 |     $1.25 |     $0.62 |     $0.46 |      $0.31 |
| Checking, 2 calls                   |     $0.25 |     $0.33 |     $0.33 |     $0.25 |      $0.17 |
| **Total**                           | **$2.13** | **$4.95** | **$2.84** | **$2.20** |  **$1.45** |

These are calculated planning figures, at list prices read on 2026-12-25. A token is a piece of a word, and providers charge for each one. The figures follow the rules of the [spending limit](/details/settings#spending-limit) and assume 30,000 tokens for each paper, a ranking of 60 papers, and one round of corrections. A second round and a proposed edit to your profile add a call each. Every reply counts at its full allowance of 5,000 to 20,000 tokens, so shorter replies cost less. A reply with long reasoning can exceed its allowance.

The default limit of \$5 is close to the total for Anthropic. When the limit pays for only some of the chosen papers, the run reads those if there are at least 10, and names the others on the page.

To spend less, read fewer papers or choose a cheaper model for reading. The list of briefings shows what each run of the app cost.

## Google (Gemini) {#google}

1. Sign in at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) and click **Create API key**.
2. Link a Cloud Billing account to the key's project, and prepay at least \$5 ([Google's instructions](https://ai.google.dev/gemini-api/docs/billing)).
3. Add the key:

   ```bash
   GOOGLE_AI_API_KEY=your-key
   ```

**Free tier:** Without billing, `gemini-helium` is free up to a daily number of requests that Google shows in [AI Studio](https://aistudio.google.com/) and does not publish. In December 2026, users reported about 20 a day. One run with 12 full reads sends about that many. A run that reaches the limit stops, and you can continue it after midnight Pacific time. Google uses the prompts of the free tier to improve its products.

**Older keys:** Google rejects a key that starts with `AIza` and is marked **Unrestricted** in AI Studio. Hover over the mark, click **Add restrictions**, and restrict the key to the Gemini API.

## Anthropic (Claude) {#anthropic}

1. Create an account at [platform.claude.com](https://platform.claude.com/). New accounts receive a one-time credit of about \$5.
2. Open **Settings > API Keys** and create a key. Copy it at once, because it is shown in full only one time.
3. Add the key:

   ```bash
   CLAUDE_API_KEY=sk-ant-api03-...
   ```

**Data retention:** The default models for ranking, reading, and writing need an organization that keeps data for 30 days. Without that setting, their calls fail with HTTP 400. Choose `claude-opus-5.5` or `claude-sonnet-5.6` in this case.

## OpenAI (GPT) {#openai}

1. Create an account at [platform.openai.com](https://platform.openai.com/signup). API use is billed separately from ChatGPT.
2. Open **Settings > Billing** and buy at least \$5 of credit.
3. Create a key at [platform.openai.com/api-keys](https://platform.openai.com/api-keys), and copy it at once.
4. Add the key:

   ```bash
   OPENAI_API_KEY=sk-proj-...
   ```

**First call:** `You exceeded your current quota` means that the account has no credit.

## xAI (Grok) {#xai}

1. Create an account at [console.x.ai](https://console.x.ai). API use is billed separately from a Grok subscription.
2. Buy credit under **Billing > API spend management**. Leave automatic top-ups off if the balance should limit what you spend.
3. Create a key on the page **API Keys**, and add it:

   ```bash
   XAI_API_KEY=xai-...
   ```

**Data:** xAI states that it keeps requests and replies for 30 days to look for abuse, and does not train on them without permission.

## OpenRouter {#openrouter}

OpenRouter passes each request on to a company that hosts the model you chose. One key reaches models from Meta, DeepSeek, Mistral, Qwen, and others.

1. Create an account at [openrouter.ai](https://openrouter.ai) and buy credit. A purchase by card costs a fee of 5.5 percent, at least \$0.80.
2. Create a key on the page **Keys**, and add it:

   ```bash
   OPENROUTER_API_KEY=sk-or-...
   ```

**Data:** OpenRouter and the host both receive the papers, your profile, and your notes. Aparture asks OpenRouter to use only hosts that do not collect user data.

**Quality:** Nobody has compared Aparture's grades and briefings on these models. Compare a few runs with a provider that you know before you rely on them.

**Other models:** Name them in `.env.local` as OpenRouter writes them, with commas between names. They then appear in every model menu. Aparture has no price for them before a call, so the spending limit counts only the calls that are finished.

```bash
APARTURE_OPENROUTER_MODELS=qwen/qwen4-max,z-ai/glm-5.4
```

## Next

- [Start with the app](/start/app)
- [Settings and models](/details/settings)
