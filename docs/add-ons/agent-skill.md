# Running as an agent skill

The agent skill writes an arXiv briefing inside a chat or coding product that you already use, such as Claude Code. It needs no provider API key, because the product's own model does the reading and writing under your subscription.

The skill is the folder `.claude/skills/aparture/` in the repository. It holds instructions for the model, command-line scripts, and the briefing's page template. The [web app and the command line](/concepts/pipeline) follow the same rules with a provider that you choose. When all of them use one [memory folder](#the-memory-folder), they share your profile, your reactions, and the record of papers that were screened.

## What a run does

1. **Read the memory:** The skill starts from a folder of plain files that holds your profile, the papers it screened before, its notes on the ones it read, and your reactions.
2. **Get the papers:** A script fetches every arXiv announcement since the last briefing, up to 30 days back, in the categories you chose.
3. **Screen every paper:** Each abstract gets a grade for how well it fits your profile, a grade for how strong the work looks, and a short reason.
4. **Read the best ones in full:** The skill reads the 12 papers at the top of its ranking, or the number you set, from arXiv's web version or the PDF, and writes notes with exact quotes.
5. **Write one page:** The briefing groups the papers into themes. It explains the problem, the idea, the result, and the limits of each paper, and lists every paper it screened with its reason.
6. **Check it:** A script builds the page once every quote matches the saved text of its paper and every number appears in a source. A number attached to the wrong thing can pass, so check a paper before you cite it.
7. **Save the run:** The grades, notes, and briefing go into the memory folder.

You can star a paper, skip it with a reason, or add a note on the page. The <span class="ui-action">Copy for the chat</span> button copies these reactions, and pasting them into the chat saves them. When three or more reactions from at least two briefings point the same way, the next briefing proposes one edit to your profile or your rules. The edit is made after you accept it.

## Make a podcast

Ask for `"a podcast of this briefing"`, or of an earlier one by its date. The skill plans an episode, checks the plan against its notes on the papers, and gives you a ZIP file for [Gemini Notebook](https://notebook.google.com), whose hosts do the talking. `INSTRUCTIONS.md` in the ZIP file has the three steps to take there. You can edit the plan, `discussion-guide.md`, before you upload it.

Name a length if you want another than 10 to 15 minutes: short is 5 to 8 minutes, and long is 20 to 30.

The files hold the briefing and the skill's notes on its papers. Your profile stays out of them, but the briefing can mention your work and papers that you starred.

You can also ask for the two hosts' script. It is a text file, and the skill has no voices of its own. The [podcast add-on](/add-ons/podcast) describes the format.

## Install

The skill needs Python 3.10 or later and no Python packages. The scripts connect to `arxiv.org` and `oaipmh.arxiv.org`. Some products block network access for scripts until you allow these addresses in their settings. A browser that the model controls works as a backup. The scripts cannot check quotes from a paper that was read in a browser.

- **Claude Code, in this repository:** Clone the repository and open it. Claude Code finds the skill by itself, and you can skip `npm ci`.
- **Claude Code, everywhere:** Copy the folder to `~/.claude/skills/aparture`.
- **Products that look in `.agents/skills`:** The repository has a link there to the same folder.
- **Products that take a skill as a ZIP file:** Make one from the repository's root and upload it:

  ```bash
  cd .claude/skills && zip -r ~/aparture-skill.zip aparture
  ```

Then ask for `"my arXiv briefing"`. The first time, the skill asks what you work on, drafts a profile, and suggests arXiv categories. The first briefing covers the newest announcement.

Installing `pdftotext` (from Poppler) is optional. It lets the scripts read a paper that arXiv offers as a PDF alone.

## The memory folder

The folder is usually named `aparture-memory` and sits in your working folder or project. You can open, edit, and move every file in it.

| File or folder     | What it holds                                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `profile.md`       | What you work on, in your words                                                                                       |
| `learned.md`       | Your rules for choosing papers, for writing the briefing, and for podcasts                                            |
| `config.json`      | Your arXiv `categories`, `fullReads`, the number of papers to read in full, and for the app the `models` of each step |
| `runs/`            | Every past run, with each paper's grades and reason                                                                   |
| `notes/`           | Notes on the papers read in full                                                                                      |
| `feedback.jsonl`   | Your reactions, one on each line                                                                                      |
| `profile-history/` | Earlier versions of your profile                                                                                      |

[FORMAT.md](https://github.com/joshspeagle/aparture/blob/main/.claude/skills/aparture/FORMAT.md) describes each file. Keep the memory folder outside the skill's own folder, because an update replaces the skill. A product that keeps no files between chats gives you a ZIP of the folder at the end of a run, and you attach it to the next one.

The folder shows what you read and what you thought of it, so keep it private. Git ignores `aparture-memory/` and the run folders at the root of this repository.

## Share the folder with the web app {#copy-from-the-web-app}

The web app uses `aparture-memory` in the repository, or the folder in [`APARTURE_MEMORY_DIR`](/reference/environment#aparture-memory-dir). Point the setting to the skill's folder, or let the skill use the app's folder, and both work from one profile. The app's <span class="ui-action">Settings</span> page shows which folder it uses.

If you used the web app before December 2026, your profile, notes, and feedback are in the browser. Copy them into the folder under **From an earlier version** on the same page:

- **Your profile:** The folder keeps its own profile when the two differ, unless you tick <span class="ui-action">Replace the profile with the one from this browser</span>. The earlier one moves to `profile-history/`.
- **Your notes:** They become rules in `learned.md`, up to 12 under each heading.
- **Your briefings:** Those in `reports/briefings`, and any that the browser could not save there, become runs in the folder.
- **Your feedback:** Stars, dismissals, comments, and changed verdicts become reactions.

Copying again adds only what is new, and the originals stay where they are.

## Customize it

- **Rules:** Add a bullet under `## Selection`, `## Writing`, or `## Podcast` in `learned.md`, or tell the skill in the chat. In the skill, your rules take priority over its own instructions, apart from the five commitments at the top of `SKILL.md`.
- **Categories and length:** Edit `categories` and `fullReads` in `config.json`.
- **The page:** Copy `page/template.html` into the memory folder, change the copy, and add `"pageTemplate": "my-page.html"` with its name to `config.json`. You can also ask the skill to make the change. An update of the skill leaves your copy alone.

## What has been tried

The skill ran from start to finish on two real arXiv days, with Claude in a cloud session. Automated tests cover the scripts on Linux.

It has not been run in another product, such as ChatGPT or Gemini, on Windows, or as a scheduled task. The instructions have a section for unattended runs. A scheduled run needs a memory folder that lasts between runs.

The podcast files were made from the briefing of one of these days. No Gemini Notebook audio has been made from them yet.

## A folder from before December 2026

A folder named `aparture-state/` belongs to an earlier version of the skill. The skill leaves it as it is and makes a new memory folder. Ask it to copy your `profile.md`, your categories, and the rules in `learned.md`. The old runs and reactions in that folder are not converted.

## Next

- [Writing a good profile](/using/writing-a-profile): What to put in `profile.md`.
- [The command line](/add-ons/headless-runner): Runs with a provider key, by hand or on a schedule.
