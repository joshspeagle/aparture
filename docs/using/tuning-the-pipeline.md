# Changing the settings

Your settings are in `config.json` in the [memory folder](/add-ons/agent-skill#the-memory-folder), and the agent skill reads the same file. The app changes them on the <span class="ui-action">Settings</span> page, and the options of a single run are on the <span class="ui-action">Daily briefing</span> page.

## Options of a run

- **Spending limit:** The most that a run may spend, \$5 by default. A model call that could pass the limit is not sent. When the limit pays for only some of the chosen papers, the run reads those if there are at least 10, and names the others on the page. With fewer, it stops, and you can go on with a higher limit.
- **Let me change the choice of papers:** The run waits after ranking. You see up to 60 ranked papers with their grades and reasons, and mark the ones to read in full.
- **Cover the newest announcement alone:** Without this, a run covers every arXiv announcement since the last run, up to 30 days back. With it, a run after a longer break leaves the announcements in between out for good.

The model calls of one run cost money at your provider. [API keys](/getting-started/api-keys#cost) gives planning figures.

## Settings

- **Categories:** Every new paper of these categories is graded. More categories mean more grading calls and a longer list to choose from ([arXiv categories](/concepts/arxiv-categories)).
- **Papers to read in full, at most:** 12 by default. Reading costs the most, so this number changes the price of a run more than any other setting. A run reads fewer papers when fewer have a Fit of 5 or higher.
- **Models:** One menu for each of the five steps ([Model selection](/concepts/model-selection)).

## Settings in the file alone

`"pageTemplate": "my-page.html"` in `config.json` uses your own page layout from the memory folder. Copy `.claude/skills/aparture/page/template.html` there under that name, and change the copy. A page made from an older template may not be able to save reactions in the app, and the app says so.

## Changing how papers are judged

Your profile and rules are the place for this ([Writing a good profile](/using/writing-a-profile)). The grading scales and the rules for choosing are in `.claude/skills/aparture/rules/grading.md`, and the agent skill uses the same file ([Prompts](/reference/prompts)).

These limits are fixed in the code:

| Limit                                                   | Value              | Where                   |
| ------------------------------------------------------- | ------------------ | ----------------------- |
| Least Fit for the ranking                               | 3                  | `lib/daily/choose.js`   |
| Papers in the ranking                                   | 60                 | `lib/daily/choose.js`   |
| Least Fit for a full read, unless you choose the papers | 5                  | `lib/daily/choose.js`   |
| Papers screened before are left out for                 | 90 days            | `lib/daily/fetchNew.js` |
| Text of a paper that is read                            | 300,000 characters | `lib/daily/read.js`     |

## Next

- [Model selection](/concepts/model-selection)
- [How a run works](/concepts/pipeline)
