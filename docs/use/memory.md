# The memory folder

Everything that Aparture knows about you is in one folder of plain files, named `aparture-memory`. The skill keeps it inside its own folder and updates it after every run. The app and the command line can use the same folder. You can open, edit, move, and copy it.

## What it holds

| File or folder     | What it holds                                                                                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profile.md`       | What you work on, in your words                                                                                                                                  |
| `learned.md`       | Your rules for choosing papers, for writing the briefing, and for podcasts                                                                                       |
| `config.json`      | Your arXiv `categories`, the number of papers to read in full (`fullReads`), and for the app the `models`. It can also hold [more settings](/reference/settings) |
| `runs/`            | Every past run, with each paper's grades and reason, and the briefing                                                                                            |
| `notes/`           | The notes on the papers read in full                                                                                                                             |
| `feedback.jsonl`   | Your reactions, one on each line                                                                                                                                 |
| `profile-history/` | Earlier versions of your profile                                                                                                                                 |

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

The skill keeps the folder inside its own, next to its instructions and scripts. On your computer, every run and every reaction changes the files there. In a chat app, you [save the updated skill](#cloud) after a run.

The app and the command line use the skill's folder once you link them:

- **In the skill:** Say "use my memory in the app too".
- **In the app:** Open <span class="ui-action">Settings</span>, write the path of `aparture-memory` in the skill's folder under **Memory folder**, and click <span class="ui-action">Use this folder in the app and the skill</span>.

Until you link one, the app uses the memory of the skill in its own repository, or else `aparture-memory` in the repository's folder. The place is saved in the file `.aparture/memory-folder` in your home folder. If `.env.local` sets [`APARTURE_MEMORY_DIR`](/reference/environment#aparture-memory-dir), the app uses that folder.

To keep the folder outside the skill, move it there and name its new place in the app or to the skill. The skill uses a named folder when it has none of its own.

### Update the skill without losing the memory {#update}

Do not delete the skill's folder, because your memory is in it. Ask the skill to update itself, or copy the new files over the old ones:

::: code-group

```bash [macOS, Linux, WSL]
git clone --depth 1 https://github.com/joshspeagle/aparture.git aparture-new &&
  cp -R aparture-new/.claude/skills/aparture/. ~/.claude/skills/aparture/ &&
  rm -rf aparture-new
```

```powershell [Windows]
git clone --depth 1 https://github.com/joshspeagle/aparture.git aparture-new
if ($?) {
  Copy-Item aparture-new\.claude\skills\aparture\* ~\.claude\skills\aparture -Recurse -Force
  Remove-Item aparture-new -Recurse -Force
}
```

:::

The new copy holds no memory, so yours stays as it is. If you use the skill inside the repository, `git pull` is enough.

### Allow the skill's folder {#allow}

Some products limit an agent to the folder that you start it in. If yours refuses to write the memory folder, or asks each time, allow the folder once. The file `.aparture/memory-folder` in your home folder needs the same permission when you name the place through the skill.

| Product            | How to allow the folder                                                                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Antigravity        | <span class="ui-action">Settings > Permissions > Tool permissions > File access rules</span>, for reads and writes ([Antigravity's documentation](https://antigravity.google/docs/permissions/)) |
| Claude Code        | `/add-dir`, or `additionalDirectories` in its settings ([Claude Code's documentation](https://code.claude.com/docs/en/permissions))                                                              |
| Codex              | `writable_roots` under `[sandbox_workspace_write]` in its configuration ([OpenAI's documentation](https://learn.chatgpt.com/docs/sandboxing))                                                    |
| Gemini CLI         | `context.includeDirectories` in its settings ([Gemini CLI's documentation](https://geminicli.com/docs/reference/configuration/))                                                                 |
| GitHub Copilot CLI | `--add-dir` ([GitHub's documentation](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-programmatic-reference))                                                            |

### In a chat or a cloud session {#cloud}

A chat app starts each conversation from the skill that you uploaded. After a run and after a review, the skill gives you the file `aparture.skill`, which holds the skill and its whole memory. Save it in place of the skill that you have:

- **Claude:** Use the button on the file's card if it has one. Otherwise, upload the file on the **Plugins** page in place of the old skill.
- **ChatGPT:** Choose **Create** and **Upload from your computer** in the list of skills, and remove the old one.
- **Other products:** The file is a ZIP file with the folder `aparture`. Install it in place of the old one.

Keep the file until the new skill is in place. If you skip one, its run is missing from the next conversation. Give the file to the skill later, and it adds what is missing. The memory has to fit the product's limits for a skill, and the skill tells you when it comes near them.

A scheduled run has nobody to save the file. Give it a folder that lasts between sessions, such as the files of a project. The skill can note that folder's place in its `config.json` (`keptAt`), so that every session finds the newest runs there. A connected drive such as Dropbox, Google Drive, or OneDrive also works.

## What leaves your computer {#privacy}

Keep the folder private, because it holds your reading history and your comments. Git does not commit it when it is in the `aparture` repository. A file `aparture.skill` holds the whole folder, so do not share it. A briefing page holds your profile and your rules too, so share one only with people who may read them. To give somebody the skill, point them to the repository. A run sends text to these places:

- **The model:** Your profile, your rules, your reactions and comments, the notes, and the texts of the papers go to the model that does the step. With a [provider](/start/keys#notes), that is the provider's server. With the skill, it is the product that runs it, which can also show the page as a private web page in your account there. With [your own server](/start/own-server), these texts stay there.
- **arXiv:** It gets requests for lists and papers, and none of your files.
- **Podcast services:** They get the files or the script of an [episode that you ask for](/use/podcast).

Aparture has no server of its own and collects no usage data. Next.js, the framework of the app, sends its makers anonymous data about its commands, and `npx next telemetry disable` turns this off. A briefing page loads fonts from `fonts.googleapis.com` (which serves font files from `fonts.gstatic.com`) and KaTeX from `cdnjs.cloudflare.com` to draw formulas.

## Share it between the skill and the app {#share}

On one computer, the skill and the app use the same folder as soon as you [link them](#where). Both then work from one profile, skip the papers that the other one screened, and show each other's briefings and reactions. If one of them changes your profile while you type in the app, saving stops with a message, and your text stays in the editor.

If you already have two folders, or a skill in a chat app and the app on your computer, ask the skill to join them, or run this command in the repository:

```bash
python3 .claude/skills/aparture/scripts/memory.py join KEEP OTHER
```

`KEEP` gets the runs, notes, reactions, and earlier profiles that only `OTHER` holds, and `OTHER` stays as it is. `OTHER` can also be a file `aparture.skill`. The command names everything that differs or was left out, such as two versions of the profile, so that you can choose. To use one folder on several computers, keep it in a synced folder, and name its place on each of them. When two computers change a file at once, some services save a second copy of it. `join` also takes such a copy of `feedback.jsonl` in place of `OTHER`.
