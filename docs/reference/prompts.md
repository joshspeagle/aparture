# Prompts

The prompts are Markdown files in two places. Both are read from disk for every call, so an edit takes effect with the next call and needs no restart.

- **`prompts/`** holds what a model sees and what it returns.
- **`.claude/skills/aparture/`** holds the rules for judging, reading, writing, and podcasts. The agent skill uses the same files.

## The daily run

Each prompt gets your profile and your rules for the step in place of `{{reader}}`, and sections of the skill's rules in place of `{{rules}}`:

| File in `prompts/`    | What it asks for                                  | Sections of the skill's rules                                       |
| --------------------- | ------------------------------------------------- | ------------------------------------------------------------------- |
| `daily-grade.md`      | Fit, Strength, and a reason for each abstract     | `rules/grading.md`: "Grades"                                        |
| `daily-choose.md`     | The ranking, and the papers to read in full       | `rules/grading.md`: "Ranking" and "Choosing"                        |
| `daily-notes.md`      | Notes on one paper                                | `rules/reading.md`: "Reading" and "Notes"                           |
| `daily-briefing.md`   | The briefing                                      | `rules/writing.md`: "The page, from top to bottom" to "Style"       |
| `daily-fact-check.md` | Errors in the briefing, compared with its sources | None                                                                |
| `daily-cold-read.md`  | What a new reader understands from the page alone | None, and no profile                                                |
| `daily-fix.md`        | Corrections, field by field                       | The same as for `daily-briefing.md`                                 |
| `daily-suggest.md`    | One proposed edit, or one question                | None. It gets the profile, the rules, and your reactions one by one |

Your rules under **Selection** go to grading, ranking, and the notes. Those under **Writing** go to the briefing, its corrections, and the fact check.

To change what a grade means or how a briefing is written, edit the file in `rules/`. The code finds a section by its heading, and a run stops when a heading is missing. Each of these files also has sections for the skill alone, which name its scripts. Keep commands and file names there.

## Podcasts

The shared texts are in the skill's `podcast/` folder ([what each file does](/add-ons/podcast#tuning-podcast-style)). These files in `prompts/` wrap them for the web app:

| File                                                      | What it does                                                                                                                     |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `podcast-common.md`                                       | Opens every podcast prompt with the briefing, the papers, your profile, the shared `format.md`, and your rules under **Podcast** |
| `notebooklm-discussion-guide.md`                          | Asks for the plan that Gemini Notebook's hosts follow                                                                            |
| `notebooklm-guide-check.md`                               | Checks this plan against the notes on the papers                                                                                 |
| `podcast-plan.md`, `podcast-script.md`, `podcast-edit.md` | The three steps of an episode that Aparture makes                                                                                |
| `podcast-sounds.md`                                       | The sounds that the voices know                                                                                                  |
| `check-briefing.md`                                       | Compares a finished script with the papers                                                                                       |

## Slots and replies

- **Slots:** A name in double braces, such as `{{papers}}`, is a place that code fills. All slots are filled in one pass, so text that comes from a paper cannot fill another slot.
- **Papers:** Each paper stands in a `<paper>` element. Code escapes these tags inside titles and texts, so a paper cannot pose as another one. Every prompt tells the model to ignore instructions in a paper's text.
- **The form of a reply:** Most calls send a JSON Schema with the request, which fixes the form of the reply. The schemas are in the code beside each call. A prompt explains what each field means, and a new field needs a change in both places. The notes on a paper and the plan for Gemini Notebook are plain text.

Some short texts are in the code, such as the second request after notes without a correct quote (`lib/daily/read.js`) and the speaking style for Google's voices (`lib/podcast/voiceChapter.js`). A change to them needs a restart of the app.

## Next

- [How a run works](/concepts/pipeline)
- [Changing the settings](/using/tuning-the-pipeline)
