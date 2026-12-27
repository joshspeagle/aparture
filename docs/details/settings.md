# Settings and models

Your settings are in `config.json` in the [memory folder](/use/memory). The app changes them on the <span class="ui-action">Settings</span> page and saves each change at once, or a number when you leave its field. The skill reads the categories and the number of papers from the same file, and ignores the models.

<Shot name="app-settings" alt="The Settings page of the app, with the arXiv categories, the number of papers to read in full, and the first model menus." :width="1120" :height="900">

The Settings page with the settings of the example briefing.

</Shot>

## Options of one run {#run-options}

These are on the <span class="ui-action">Daily briefing</span> page.

- **Spending limit:** The most that a run may spend, \$5 by default ([below](#spending-limit)).
- **Let me change the choice of papers:** The run waits after ranking and shows up to 60 papers with their grades and reasons. You mark the ones to read in full.
- **Cover the newest announcement alone:** The run leaves out older announcements that wait ([Which papers a run covers](/details/papers)).

## Settings for every run

- **Categories:** Every new paper of these is graded.
- **Papers to read in full, at most:** 12 by default. This number changes the price of a run more than any other setting. A run reads fewer when fewer papers have a Fit of 5 or higher.
- **Models:** One menu for each step that uses a model.
- **Page layout:** The page of a briefing can come from your own template. Copy `.claude/skills/aparture/page/template.html` into the memory folder, change the copy, and add its name to `config.json` as `"pageTemplate": "my-page.html"`. The skill makes such a change when you ask for it.

## The spending limit {#spending-limit}

Before each call, Aparture estimates its highest cost from the length of the prompt and an allowance for the reply. The allowance is 5,000 tokens for the notes on a paper, 20,000 for the briefing and for each correction, and 10,000 for every other call. A call that could pass the limit is not sent.

A run can still pass the limit. A prompt can have more tokens than the estimate of one for every four characters, and a reply can be longer than its allowance. A model without a known price counts as \$0 before its call.

Before the first full read, Aparture sets money aside for the briefing, one correction, and the two checks. When the limit pays for only some of the chosen papers, the run reads those if there are at least 10. With fewer, it stops, and you can continue it with a higher limit.

[What a run costs](/start/keys#cost) gives planning figures for each provider.

## Models for each step {#models}

Some steps share a model. The writing model also corrects the briefing and proposes edits.

| Step     | What the model does                                                        | Name in `config.json` |
| -------- | -------------------------------------------------------------------------- | --------------------- |
| Grading  | Grades every abstract                                                      | `grading`             |
| Ranking  | Puts the best papers in order and chooses the ones to read in full         | `ranking`             |
| Reading  | Reads the text of each chosen paper and writes notes                       | `reading`             |
| Writing  | Writes the briefing, corrects it, and proposes a change to your profile    | `writing`             |
| Checking | Compares the briefing with its sources, and reads the page as a new reader | `checking`            |

Without a choice of yours, every step uses the default of the first provider that has a key, in the order Google, Anthropic, OpenAI, xAI, and OpenRouter:

| Step     | Google          | Anthropic           | OpenAI        | xAI        | OpenRouter                       |
| -------- | --------------- | ------------------- | ------------- | ---------- | -------------------------------- |
| Grading  | `gemini-helium` | `claude-sonnet-5.6` | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |
| Ranking  | `gemini-helium` | `claude-opus-5.6`   | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |
| Reading  | `gemini-helium` | `claude-opus-5.6`   | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |
| Writing  | `gemini-helium` | `claude-opus-5.6`   | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |
| Checking | `gemini-helium` | `claude-sonnet-5.6` | `gpt-6.2-sol` | `grok-4.7` | `openrouter/meta/muse-spark-1.3` |

To choose other models, consider what each step costs:

- **Reading** is one call for each paper with its whole text. A cheaper model lowers the price most here.
- **Writing** is a few calls for each run, so a stronger model adds a limited cost.
- **Checking** finds more with another model than the writer's, because a model can miss its own errors.

You can mix providers when each has a key. A model on [your own server](/start/own-server) is used only for the steps that you set to it. The podcast card has a model menu of its own, which starts at the writing model.

## Check the keys and models {#check}

<span class="ui-action">Check the keys and models, free</span> lists each model with ✓ or ✗ and a message. No provider bills this check.

| Provider          | What the check does                                                                |
| ----------------- | ---------------------------------------------------------------------------------- |
| Anthropic, Google | Counts the tokens of a small message, which tests the key and the model            |
| OpenAI, xAI       | Looks up the model with your key                                                   |
| OpenRouter        | Looks up the key, and whether a host of the model can give replies in a fixed form |
| Your own server   | Looks for the model in the server's list                                           |

The check cannot see whether your account has credit, so a run can still fail after it.

## Models and prices {#prices}

Prices are in US dollars per million tokens, for input and output, from the providers' lists on 2026-12-25. The reasoning of a model is billed as output. A flagship is the provider's strongest model, a main model suits most work, a small one suits many simple calls, and a backup stands in for another model of the table.

### Anthropic

| Model               | Role     | Input / Output |
| ------------------- | -------- | -------------- |
| `claude-fable-5.2`  | Flagship | $8 / $40       |
| `claude-opus-5.6`   | Main     | $4 / $20       |
| `claude-sonnet-5.6` | Main     | $2 / $10       |
| `claude-haiku-5.5`  | Small    | $0.10 / $0.50  |
| `claude-opus-5.5`   | Backup   | $4 / $20       |

Haiku costs five times as much for a prompt over 100,000 tokens. Fable 5.2 and Opus 5.6 need an organization that keeps data for 30 days, and answer HTTP 400 without it.

### OpenAI

| Model           | Role     | Input / Output |
| --------------- | -------- | -------------- |
| `gpt-6.3-astra` | Flagship | $8 / $40       |
| `gpt-6.2-sol`   | Main     | $2 / $10       |
| `gpt-6.1-terra` | Main     | $1 / $5        |
| `gpt-6-luna`    | Small    | $0.10 / $0.50  |

These prices hold for prompts up to 272,000 tokens.

### Google

| Model               | Role     | Input / Output |
| ------------------- | -------- | -------------- |
| `gemini-4-neon`     | Flagship | $3 / $15       |
| `gemini-helium`     | Main     | $1.50 / $7.50  |
| `gemini-4-carbon`   | Backup   | $4 / $20       |
| `gemini-4-hydrogen` | Backup   | $1.50 / $7.50  |

Helium and Hydrogen have a [free tier](/start/keys#google) with a low daily limit. Neon and Carbon need billing.

### xAI

| Model      | Role  | Input / Output |
| ---------- | ----- | -------------- |
| `grok-4.7` | Main  | $2 / $6        |
| `grok-4.3` | Small | $1.25 / $2.50  |

Both cost twice as much for a prompt of 200,000 tokens or more.

### OpenRouter

| Model                                          | Role  | Input / Output |
| ---------------------------------------------- | ----- | -------------- |
| `openrouter/meta/muse-spark-1.3`               | Main  | $1.25 / $4.25  |
| `openrouter/deepseek/deepseek-v4.1-flash-1214` | Main  | $0.15 / $0.60  |
| `openrouter/meta/muse-ember-1.1`               | Small | $0.07 / $0.35  |

The roles follow the makers' descriptions. Aparture counts what OpenRouter charged for a call once it is finished. OpenRouter also sets credit aside for the longest reply that a call can give, so a low balance can stop a run with HTTP 402 before the credit is used up.

Check the providers' pages for present prices: [Anthropic](https://claude.com/pricing), [OpenAI](https://developers.openai.com/api/docs/pricing), [Google](https://aistudio.google.com/docs/pricing), [xAI](https://docs.grok.com/developers/pricing), and [OpenRouter](https://openrouter.ai/models).

## Next

- [How a run works](/details/run)
- [Change Aparture's instructions](/details/prompts)
