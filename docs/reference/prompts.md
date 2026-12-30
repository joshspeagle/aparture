# Change Aparture's instructions

Your [profile and rules](/use/profile) are the place for your own preferences. The files below set how Aparture judges papers, writes briefings, and plans podcasts for every reader. An update with `git pull` stops when it would overwrite a file that you changed, so keep your changes in a branch of your own.

The texts are Markdown files in these folders:

- **`.claude/skills/aparture/`** holds the rules for judging, reading, writing, and podcasts. The skill and the app both use them.
- **`prompts/`** holds what the app adds: what a model sees, and the form of its reply.

A change takes effect without a restart of the app, unless a table below says otherwise. In every file, keep the names in double braces, such as <code v-pre>{{papers}}</code>, because Aparture fills them.

## The daily run

| File in `prompts/`    | What it asks for                                  | What it takes from the skill's rules                          |
| --------------------- | ------------------------------------------------- | ------------------------------------------------------------- |
| `daily-grade.md`      | Fit, Strength, and the reasons for each abstract  | `rules/grading.md`: "Grades"                                  |
| `daily-choose.md`     | The ranking, and the papers to read in full       | `rules/grading.md`: "Ranking" and "Choosing"                  |
| `daily-notes.md`      | Notes on one paper                                | `rules/reading.md`: "Reading" and "Notes"                     |
| `daily-briefing.md`   | The briefing                                      | `rules/writing.md`: "The page, from top to bottom" to "Style" |
| `daily-fact-check.md` | Errors in the briefing, compared with its sources | `rules/checking.md`: "Fact check"                             |
| `daily-cold-read.md`  | What a new reader understands from the page       | `rules/checking.md`: "Cold read"                              |
| `daily-fix.md`        | Corrections, field by field                       | The same as `daily-briefing.md`                               |
| `daily-suggest.md`    | One proposed edit, or one question                | Nothing                                                       |

To change what a grade means, how a briefing is written, or what the checks look for, edit the file in `rules/`. The lengths in `rules/writing.md` also stand in `rules/lengths.json`, which the scripts and the app measure with. Change both, and restart the app afterward. Keep the headings of the files in `rules/`, because the code finds each section by its heading, and a run stops when one is missing.

Every prompt except `daily-cold-read.md` also gets your profile. Grading, ranking, and the notes get your rules under **Selection**. The briefing, its corrections, and the fact check get those under **Writing**.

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
