# The memory folder

Everything that Aparture knows about you is in one folder of plain files, named `aparture-memory`. The skill, the app, and the command line read and write the same files. You can open, edit, move, and copy the folder.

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

<Fig name="memory" alt="A table of the seven files and folders against the steps of a run. The steps from Grade to Propose read the profile and the rules, and every step reads the settings. Fetch, Grade, Rank, Write, Check and Propose read the past runs, Write and Check read the notes, and Grade, Rank, Write, Check and Propose read the reactions. Save writes the runs and the notes. You change the profile, the rules, the settings, the reactions and the earlier profiles.">

Which step of a run in the app reads each file, and who changes it. A run adds its papers, notes, and briefing at the end. You change your profile, rules, settings, and reactions, and your profile and rules also change when you accept an edit that a briefing proposes.

</Fig>

- **Papers are screened once.** A run leaves out every paper that a run of the last 90 days screened, whether the skill or the app did it.
- **Your reactions change later grades** ([how much](/use/briefing#effect)).
- **The writing model sees earlier notes,** so the briefing can say what a new paper changes about one that you read before.

## Ask about earlier papers {#ask}

The skill can search every paper that was ever screened. Ask in the chat, for example "What did we read about selection effects?" It answers with the papers, their dates, and the recorded reasons, and it can open the notes. The app shows the past briefings and has no search over papers.

## Where to keep it {#where}

- **App and command line:** `aparture-memory` in the repository, or the folder that [`APARTURE_MEMORY_DIR`](/reference/environment#aparture-memory-dir) names. Settings shows the place at the bottom of the page.
- **Skill in a terminal or an editor:** `aparture-memory` in the folder that you work in.
- **Skill in a chat that keeps no files:** a ZIP file that the skill gives you, and that you attach to your [next chat](/start/skill#chat).

Keep the folder outside the skill's own folder, because an update replaces the skill. A copy of the folder is a full backup.

## What leaves your computer {#privacy}

Keep the folder private, because it holds your reading history and your comments. Git does not commit it when it is in the `aparture` repository. A run sends text to these places:

- **The model:** Your profile, your rules, your reactions and comments, the notes, and the texts of the papers go to the model that does the step. With a [provider](/start/keys#notes), that is the provider's server. With the skill, it is the product that runs it, which can also show the page as a private web page in your account there. With [your own server](/start/own-server), these texts stay there.
- **arXiv:** It gets requests for lists and papers, and none of your files.
- **Podcast services:** They get the files or the script of an [episode that you ask for](/use/podcast).

Aparture has no server of its own and collects no usage data. Next.js, the framework of the app, sends its makers anonymous data about its commands, and `npx next telemetry disable` turns this off. A briefing page loads fonts from `fonts.googleapis.com` (which serves font files from `fonts.gstatic.com`) and KaTeX from `cdnjs.cloudflare.com` to draw formulas.

## Share it between the skill and the app {#share}

Set `APARTURE_MEMORY_DIR` in `.env.local` to the `aparture-memory` folder that the skill uses, or start the skill in the repository, where the app's folder is. Both then work from one profile and skip the papers that the other one screened. If one of them changes your profile while you type in the app, saving stops with a message, and your text stays in the editor.
