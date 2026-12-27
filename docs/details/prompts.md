# Change Aparture's instructions

Your [profile and rules](/use/profile) are the place for your own preferences. The files below set how Aparture judges papers, writes briefings, and plans podcasts for every reader. An update with `git pull` stops when it would overwrite a file that you changed, so keep your changes in a branch of your own.

The texts are Markdown files in these folders:

- **`.claude/skills/aparture/`** holds the rules for judging, reading, writing, and podcasts. The skill and the app both use them.
- **`prompts/`** holds what the app adds: what a model sees, and the form of its reply.

A run reads the skill's rules once for each step and the prompts for every call, so a change needs no restart of the app.

## The daily run

| File in `prompts/`    | What it asks for                                  | What it takes from the skill's rules                          |
| --------------------- | ------------------------------------------------- | ------------------------------------------------------------- |
| `daily-grade.md`      | Fit, Strength, and a reason for each abstract     | `rules/grading.md`: "Grades"                                  |
| `daily-choose.md`     | The ranking, and the papers to read in full       | `rules/grading.md`: "Ranking" and "Choosing"                  |
| `daily-notes.md`      | Notes on one paper                                | `rules/reading.md`: "Reading" and "Notes"                     |
| `daily-briefing.md`   | The briefing                                      | `rules/writing.md`: "The page, from top to bottom" to "Style" |
| `daily-fact-check.md` | Errors in the briefing, compared with its sources | Nothing                                                       |
| `daily-cold-read.md`  | What a new reader understands from the page       | Nothing                                                       |
| `daily-fix.md`        | Corrections, field by field                       | The same as `daily-briefing.md`                               |
| `daily-suggest.md`    | One proposed edit, or one question                | Nothing                                                       |

To change what a grade means or how a briefing is written, edit the file in `rules/`. Keep its headings, because the code finds each section by its heading, and a run stops when one is missing.

Every prompt except `daily-cold-read.md` also gets your profile. Grading, ranking, and the notes get your rules under **Selection**. The briefing, its corrections, and the fact check get those under **Writing**.

## Fixed limits

These numbers are in the code of the app:

| Limit                                                   | Value              | File                    |
| ------------------------------------------------------- | ------------------ | ----------------------- |
| Least Fit for the ranking                               | 3                  | `lib/daily/choose.js`   |
| Papers in the ranking                                   | 60                 | `lib/daily/choose.js`   |
| Least Fit for a full read, unless you choose the papers | 5                  | `lib/daily/choose.js`   |
| Papers screened before are left out for                 | 90 days            | `lib/daily/fetchNew.js` |
| Text of a paper that is read                            | 300,000 characters | `lib/daily/read.js`     |

## Podcasts {#podcasts}

These files in `.claude/skills/aparture/podcast/` shape every episode, whether the skill or the app plans it:

| File                                  | What it holds                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------ |
| `format.md`                           | What an episode is: the listener, the two hosts, and what they may claim       |
| `plan.md`, `plan-check.md`            | How papers are chosen and timed, and the faults to look for in a plan          |
| `script.md`, `edit.md`                | How the conversation should sound, and the faults to look for in a script      |
| `focus-prompt.txt`, `instructions.md` | The two texts in the ZIP file that are not sources                             |
| `lengths.json`                        | The minutes and the number of papers for each length. A change needs a restart |

In `prompts/`, the files `podcast-*.md` and `notebooklm-*.md` add the sources and the form of the reply. `podcast-sounds.md` lists the sounds that the voices know. A new sound also has to be added to `lib/podcast/marks.js`. `check-briefing.md` compares a finished script with the papers.

Keep the form `[[arXiv ID]]` in scripts. Aparture turns it into a link in the transcript and leaves it out of the speech.

## Slots and replies

- **Slots:** A name in double braces, such as <code v-pre>{{papers}}</code>, is a place that Aparture fills. Text that comes from a paper cannot fill another slot.
- **Papers:** Each paper stands in a `<paper>` element, and Aparture escapes these tags inside titles and texts. The prompts tell the model to ignore instructions in a paper.
- **The form of a reply:** Most calls send a JSON schema that fixes it. The schemas are in the code beside each call, so a new field needs a change in both places.

## Next

- [How a run works](/details/run)
- [Settings and models](/details/settings)
