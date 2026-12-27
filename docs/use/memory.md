# The memory folder

Everything that Aparture knows about you is in one folder of plain files, named `aparture-memory`. The skill and the app read and write the same files. You can open, edit, move, and copy the folder.

## What it holds

| File or folder     | What it holds                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| `profile.md`       | What you work on, in your words                                                                           |
| `learned.md`       | Your rules for choosing papers, for writing the briefing, and for podcasts                                |
| `config.json`      | Your arXiv `categories`, the number of papers to read in full (`fullReads`), and for the app the `models` |
| `runs/`            | Every past run, with each paper's grades and reason, and the briefing                                     |
| `notes/`           | The notes on the papers read in full                                                                      |
| `feedback.jsonl`   | Your reactions, one on each line                                                                          |
| `profile-history/` | Earlier versions of your profile                                                                          |

[FORMAT.md](https://github.com/joshspeagle/aparture/blob/main/.claude/skills/aparture/FORMAT.md) describes every field.

## How a run uses it

<Fig name="memory" alt="A table of the seven files and folders against the steps of a run. The steps from Grade to Propose read the profile and the rules. Fetch reads the settings and the past runs. Save writes the runs and the notes. You change the profile, the rules, the settings, the reactions and the earlier profiles.">

Which step of a run in the app reads each file, and who changes it. A run adds its papers, notes, and briefing at the end. Your profile, rules, settings, and reactions change through you, and an accepted edit counts as yours.

</Fig>

- **Papers are screened once.** A run leaves out every paper that a run of the last 90 days graded, whether the skill or the app did it.
- **Reactions reach similar papers.** With each new abstract, the grading model also gets up to two earlier papers that share its vocabulary, and what you did with them.
- **Earlier notes reach the writer.** The briefing can say what a new paper changes about one that you read before.

## Ask about earlier papers {#ask}

The skill can search every paper that was ever screened. Ask in the chat:

- "What did I star on streams since May?"
- "Why was the Gaia paper left out?"
- "What did we read about selection effects?"

It answers with the papers, their dates, and the recorded reasons, and it can open the notes. The app shows the past briefings and has no search over papers.

## Where to keep it {#where}

- **App and command line:** `aparture-memory` in the repository, or the folder that [`APARTURE_MEMORY_DIR`](/details/environment#aparture-memory-dir) names. Settings shows the place at the bottom of the page.
- **Skill in Claude Code:** `aparture-memory` in the folder that you work in.
- **Skill in a chat that keeps no files:** The skill gives you a ZIP file of the folder at the end of a run. Attach it to your next chat.

Keep the folder outside the skill's own folder, because an update replaces the skill. A copy of the folder is a full backup.

The folder shows what you read and what you thought of it, so keep it private. Git ignores `aparture-memory/` at the root of this repository.

## Share it between the skill and the app {#share}

Set `APARTURE_MEMORY_DIR` in `.env.local` to the `aparture-memory` folder that the skill uses, or start the skill in the repository, where the app's folder is. Both then work from one profile and skip the papers that the other one screened. If one of them changes your profile while you type in the app, saving stops with a message, and your text stays in the editor.

## Copy the data of an earlier version {#earlier-version}

Before December 2026, the app kept your profile, notes, and feedback in the browser, and its briefings in `reports/briefings`. Open <span class="ui-action">Settings</span> in the browser that you used. Under **From an earlier version**, click <span class="ui-action">Copy to the memory folder</span>:

- **Profile:** The folder keeps its own profile when the two differ, unless you tick <span class="ui-action">Replace the profile with the one from this browser</span>. The replaced one moves to `profile-history/`.
- **Notes:** They become rules in `learned.md`, up to 12 under each heading.
- **Briefings:** They become runs in the folder. They show their old grade, one number out of 10, in the reason for each paper.
- **Feedback:** Stars, dismissals, comments, and changed verdicts become reactions.

Copying again adds only what is new, and the originals stay where they are.

A folder named `aparture-state` belongs to an older version of the skill. Ask the skill to make a new folder with a copy of your profile, categories, and rules. The old runs and reactions are not converted.

## Next

- [Write your profile and rules](/use/profile)
- [How a run works](/details/run)
