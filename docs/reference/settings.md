# Settings

Your settings are in `config.json` in the [memory folder](/use/memory). The app changes them on the <span class="ui-action">Settings</span> page and saves each change at once, or a number when you leave its field. The skill reads the categories and the number of papers from the same file, and ignores the models.

<Shot name="app-settings" alt="The Settings page of the app, with the arXiv categories, the number of papers to read in full, and the first model menus." :width="1120" :height="900">

The Settings page with the settings of the example briefing.

</Shot>

## Settings for every run

- **Categories:** Every new paper of these is graded ([how to choose them](/use/profile#categories)).
- **Papers to read in full, at most:** 12 by default. This number changes the price of a run more than any other setting. A run reads fewer when fewer papers have a Fit of 6 or higher and a Strength of 7 or higher.
- **Models:** One menu for each step that uses a model ([Models for each step](/reference/models)).
- **Memory folder:** The place of the folder, for the app and the skill on this computer ([where to keep it](/use/memory#where)).
- **Your names as an author:** Add the names that you publish under to `config.json`, each as arXiv shows it, such as `"authorNames": ["Ada B. Author", "A. B. Author"]`. Your own new papers then get one line on the page, and leave the full reads to papers by others. An initial does not stand for a first name, so list both forms.
- **Page layout:** The page of a briefing can come from your own template. Copy `.claude/skills/aparture/page/template.html` into the memory folder, change the copy, and add its name to `config.json` as `"pageTemplate": "my-page.html"`. The skill makes such a change when you ask for it.
- **Length of the page:** The open part of a page takes at most 15 minutes to read. For another number, add it to `config.json`, such as `"pageMinutes": 25`. Longer texts for single papers need a [rule](/use/profile#rules) under **Writing** too.

## Options of one run {#run-options}

These are on the <span class="ui-action">Daily briefing</span> page.

- **Spending limit:** The most that a run may spend, \$5 by default ([below](#spending-limit)).
- **Let me change the choice of papers:** The run waits after ranking and shows up to 60 papers with their grades and reasons. You mark the ones to read in full.
- **Cover the newest announcement alone:** The run leaves out the older announcements that wait, and later runs do not go back to them.

## The spending limit {#spending-limit}

Before each call, Aparture estimates its highest cost from the length of the prompt and an allowance for the reply. The allowance is 5,000 tokens for the notes on a paper, 20,000 for the briefing and for each correction, and 10,000 for every other call. A call that could pass the limit is not sent.

A run can still pass the limit, because these are estimates. Aparture counts one token for every four characters of a prompt, and some prompts have more. A reply can also be longer than its allowance. A model without a known price counts as \$0 until its call is finished, and a model on your own server always does.

Before the first full read, Aparture sets money aside for the briefing, its checks, and one correction. The check of the correction is paid from what is left. When the limit pays for only some of the chosen papers, the run reads those if there are at least 10. With fewer, it stops, and you can continue it with a higher limit.

[What a run costs](/start/keys#cost) gives an estimate for each provider.

## Check the keys and models {#check}

<span class="ui-action">Check the keys and models, free</span> lists each model with ✓ or ✗ and a message. No provider bills this check.

| Provider          | What the check does                                                                |
| ----------------- | ---------------------------------------------------------------------------------- |
| Anthropic, Google | Counts the tokens of a small message, which tests the key and the model            |
| OpenAI, xAI       | Looks up the model with your key                                                   |
| OpenRouter        | Looks up the key, and whether a host of the model can give replies in a fixed form |
| Your own server   | Looks for the model in the server's list                                           |

The check cannot see whether your account has credit, so a run can still fail after it.
