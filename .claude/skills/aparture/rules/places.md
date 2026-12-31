# Where the skill runs

The memory is inside the skill. This file says how a change of it lasts, how to update the skill without losing it, and how the web app uses it.

## Keeping a change

Find out first whether this product keeps the files that you change in the skill's folder.

| Where the skill runs                   | Do the files last?                                                | After a run or a closeout                            |
| -------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------- |
| An agent on the reader's computer      | Yes, when the skill is an ordinary folder that you can write to   | Nothing. The memory is already changed               |
| The same, with a skill from an account | No. The product downloads the skill again and replaces the folder | Pack the skill, or move it to an ordinary folder     |
| A chat app                             | No. The skill there is the copy that the reader uploaded          | Pack the skill, and give the reader the file to save |
| A cloud session or a scheduled run     | No. Each session starts from the uploaded copy                    | Use a folder that lasts, or pack the skill           |

The model makes no difference. With a local model, go by the agent that runs it.

An ordinary folder is one that the reader made, such as `~/.claude/skills/aparture` for Claude Code or `~/.agents/skills/aparture` for Codex, Gemini CLI and others. If the product does not let you write there, `place` makes a working copy, which later conversations in other folders do not see. Ask the reader to allow the skill's folder once, run `place` again, and `join` the working copy that it names. For several products on one computer, keep one folder and make the others links to it.

When you cannot tell whether the files last, treat them as lost, and pack the skill.

### Giving the skill back

1. Run `python3 scripts/memory.py pack MEMORY aparture.skill`. It prints how many runs and reactions the file holds. Neither number may be smaller than at the start of the conversation.
2. Give the reader the file in the way this product hands over files.
3. Tell them how to save it, in one line:
   - **Claude:** The file's card can offer to save it as a skill and to replace the old one. Otherwise, they upload it on the Plugins page in place of the old one.
   - **ChatGPT:** They choose **Create** and **Upload from your computer** in the list of skills, and remove the old one. If it asks for a ZIP file, rename `aparture.skill` to `aparture.zip`.
   - **Another product:** The file is a ZIP file with the folder `aparture`. They install it in place of the old one.
4. Say that the memory of this run is only in that file until they save it, so they keep the file until the new skill is in place. The next conversation starts from the skill that is saved then.

A tool that saves `SKILL.md` alone does not keep the memory, so don't use it for this.

If the reader did not save an earlier file, the skill lacks those runs. `join` adds them from the file, in any order: `python3 scripts/memory.py join MEMORY earlier.skill`.

### Limits

`pack` puts the past runs and notes into one compressed file, because Claude refuses a skill with more than 200 files, and OpenAI one with more than 500. Claude's guide for developers also gives 30 MB as the limit for all files together. `pack` prints both numbers. When the size comes near the limit, tell the reader, and agree on what to leave out.

## A folder that lasts between sessions

Some cloud products have one, such as the files of a project. A copy of the memory there keeps the runs that nobody is there to save.

1. **Before a run:** Look for the folder `aparture-memory` there. If there is none, copy the folder that `place` opened to that place. Write its full path in the `config.json` of both copies, as `"keptAt": "/path/to/aparture-memory"`, and pack the skill for the reader. Once they have saved it, `place` opens that folder in every session that has it.
2. **When there is one:** Use it as `MEMORY`, and never replace it with the skill's. If `place` opened the skill's own copy, `join` that copy to this folder, and set `keptAt` as in step 1. If `place` opened this folder and says that the skill's copy holds something that it lacks, `join` that copy too. When the profile, the rules or the settings of the two differ, `join` says so. Ask the reader which to keep. An unattended run goes on with those of the folder, and names the difference in its message.
3. **After every saved run and every closeout:** Pack the skill from that folder, so that the reader can save it when they are back.

## A store for runs that wait to be saved

An unattended run hands over a packed skill, and the reader may not save it that day. When the product has no folder that lasts, it can still have a private place where a session can write files and read them back, such as the files of a private artifact. The store holds copies, and the skill works without it. Without a store, the runs that the reader did not save are lost. For a connected drive, follow "With a connected drive" below.

1. **Choose it once:** The place has to be private to the reader, and has to return a file unchanged. Test that with the largest `papers.jsonl`, and compare the two files. Ask the reader before the first use, because their profile and reactions are private.
2. **Before a run:** Note which runs `MEMORY` holds. Copy these files of the store into a new folder, `STORE`, in the layout of the memory folder: `config.json`, `profile.md`, `learned.md`, `feedback.jsonl`, `profile-history/`, the runs that `MEMORY` lacks, and the notes that it lacks or has in another version. Run `join MEMORY STORE`.
3. **When `join` says that a file differs:** Go on with the one of the skill, with one exception. The store's `profile.md` or `learned.md` is the newer one when its `feedback.jsonl` has an accepted change that the skill's did not have before the `join`, and the skill has none that the store lacks. An accepted change is a line `proposal-applied`, or a `proposal-decision` with `"proposal": "chat"` and `"decision": "accept"`. Then put the skill's file into `profile-history/`, as `FORMAT.md` says, and take the store's. A change of the settings leaves no such line, so ask about `config.json`. Name every difference in the message, and run `check MEMORY`.
4. **After `closeout`:** Put the files into the store that `closeout` lists for the run, with `run.json` last. Add `feedback.jsonl` and `profile-history/` as they are now, and `config.json`, `profile.md` and `learned.md` unless a difference still waits for the reader. Replace a file only if the store still has the version that you copied.
5. **When the store grows:** Remove a run once the installed skill holds it. Go by what you noted in step 2, because `join` adds the store's runs to `MEMORY`.

## Unattended runs

Use a folder that lasts between sessions, or a store as above. After `closeout`, pack the skill and attach the file to the message if you can. A day without new papers changes nothing, so there is nothing to pack.

Many products ask the user before some commands, and a run that waits for an answer stands still until somebody gives it. The product's permission settings decide which commands those are, so these habits make such questions rarer and cannot rule them out:

- Keep every script in a file, and start it with one short command. Use no scripts inside a command, no loops that wait, and no long chains of commands.
- Read, search and write files with the product's own tools for that.
- Make a trial run while the reader is present. It shows which steps ask for permission, and the reader can then allow them where the product offers that.

If this session can neither reach such a folder nor hand over a file, say in the message that the run is not in the memory. The next run then covers the same papers again.

## Updating the skill

Never delete the skill's folder to update it, because the memory is in it. Get the new version into a new folder, such as a fresh clone of the repository, and call its `.claude/skills/aparture` `NEW`.

- **In a clone of the repository:** Run `git pull`. Git ignores the memory.
- **In another ordinary folder:** Copy the new files over the old ones with `cp -R NEW/. SKILL/`, or `Copy-Item NEW\* SKILL -Recurse -Force` on Windows. `NEW` holds no memory, so the one in `SKILL` stays.
- **For an uploaded skill:** Open the memory with `place` first. Then run the new version's script, `python3 NEW/scripts/memory.py pack MEMORY aparture.skill`. It writes the new workflow with the reader's memory. Give the reader the file.

Afterwards run `python3 scripts/memory.py check MEMORY`.

## With the web app

The app and the command line read and write the same files, so on one computer they can use the skill's own folder.

- **To link them:** Run `python3 scripts/memory.py place MEMORY` in the skill, or write the path of `aparture-memory` in the app under **Settings > Memory folder**. Both then share one profile, skip the papers that the other one screened, and show each other's briefings. Open a packed folder with `place` first, because the app cannot unpack it.
- **When the app has a memory already:** `join` the app's folder to the skill's, show the reader what differs, and then link them.
- **When the skill runs in a chat or a cloud session:** The app cannot reach it. Bring the two together on the computer: `join` the app's folder with the reader's newest `aparture.skill`, then run `pack` on the result and give them the file. A `join` adds the runs, notes and reactions of both sides. The profile, the rules and the settings can differ, and then the reader chooses.

## With a connected drive

A reader can keep the folder on a drive instead, such as Dropbox, Google Drive or OneDrive. The run then works on a copy.

1. Before the run, bring the files that changed on the drive since the last copy into a folder that the scripts can read. A first copy needs all of them. Older runs never change, so later ones need `feedback.jsonl`, `profile.md`, `learned.md`, `config.json`, and the runs and notes that are new.
2. After the run and after each closeout, put the changed files back on the drive: the ones that `closeout` lists for the run, `run.json` last, and `feedback.jsonl`, `profile.md`, `learned.md` and `profile-history/` when they differ from the drive's. Replace a file only if the drive still has the version that you copied.
3. If somebody changed `feedback.jsonl` meanwhile, fetch it again under another name, run `python3 scripts/memory.py join FOLDER THAT-FILE`, and put the result back. If it was the profile or the rules, show the reader both versions and ask.
