# The memory folder

One folder of plain files holds what aparture knows about the reader: the profile, the learned rules, every paper screened with its grades and reason, the notes on papers read, past briefings and every reaction. `FORMAT.md` describes each file.

Every run and every reaction changes the files in the folder itself, so the reader never has to send it or fetch it.

## Finding it

`python3 scripts/memory.py place` looks at `APARTURE_MEMORY_DIR`, then at the place that the reader named once, which the web app uses too, and then for a folder `aparture-memory` in or above the working folder and this skill's folder.

When it finds none, look where this product keeps things for the reader: this conversation, the instructions and files of the project, the text of the scheduled task, and the drives that are connected. If a folder turns up on this computer, save its place with `python3 scripts/memory.py place FOLDER`. Set up a new folder only when none turns up, and ask first whether the reader has one.

When the reader names another place, save it in the same way. If both places hold runs, `python3 scripts/memory.py join FOLDER OTHER` adds the runs, notes and reactions that only `OTHER` holds to `FOLDER`. It replaces nothing, and it names everything that differs or was left out. Pass that on to the reader.

## Choosing a place

The place has to last after the conversation ends, and the next run has to reach it. Agree on it with the reader once, at the setup.

- **On the reader's computer:** an ordinary folder, such as `~/aparture-memory` or one in a synced folder. If the web app is installed, use its folder. A product can ask before it writes outside the working folder, and then the reader allows this folder once. A folder inside this skill also works where the skill's own files can be changed, but an update that replaces the skill would delete it, and some products keep skills read-only.
- **In a cloud session or a chat:** the files of the project, a repository that the session saves to, or this skill's own folder if the product keeps the changes that a session makes there. `place` cannot help when each session gets a new computer. Write the place where the next session reads it: the project's instructions, this product's own memory, or the text of the scheduled task.
- **On a connected drive:** the folder stays on the drive, and the run works on a copy. See "With a connected drive".

When this product offers no such place, say so before the first run. Name what would give it one, such as a project, a connected drive, or an agent on the reader's computer.

### With a connected drive

1. Before the run, bring the files that changed on the drive since the last copy into a folder that the scripts can read. A first copy needs all of them. Older runs never change, so later ones need `feedback.jsonl`, `profile.md`, `learned.md`, `config.json`, and the runs and notes that are new.
2. After the run and after each closeout, put the changed files back on the drive: the ones that `closeout` lists for the run, `run.json` last, and `feedback.jsonl`, `profile.md`, `learned.md` and `profile-history/` when they differ from the drive's. Replace a file only if the drive still has the version that you copied.
3. If somebody changed `feedback.jsonl` meanwhile, fetch it again under another name, run `python3 scripts/memory.py join FOLDER THAT-FILE`, and put the result back. If it was the profile or the rules, show the reader both versions and ask.

## Setting up

1. Ask what the reader works on, in a few sentences, or for a link or file that shows it, such as a publication list. If they already gave you one, draft at once.
2. Draft `profile.md` in 100 to 400 words, in the first person, from what the reader told you or showed you. Name topics, methods and objects as the field names them. Separate what they work on now from what they follow, and say what to leave out.
3. Suggest the arXiv categories. Show the draft, and ask what they follow outside their own work.
4. Agree on the place, by "Choosing a place". When they agree to all of it, make the folder there with these files:

```
aparture-memory/
  config.json      {"format": 1, "categories": ["astro-ph.GA", "stat.ME"], "fullReads": 12}
  profile.md
  learned.md       the headings ## Selection, ## Writing and ## Podcast, with nothing under them
  feedback.jsonl   empty
```

Save its place with `python3 scripts/memory.py place FOLDER`. The first briefing covers the newest announcement.

A folder from an earlier aparture, such as `aparture-state`, has no `format` in its `config.json`. Leave that folder as it is, and make a new one with a copy of its `profile.md`, its rules in `learned.md` and its categories. Its old runs are not converted.

## Reactions

The page's button writes lines such as `skip 7 (2612.00007): Too incremental`. Save that text to a file and run `python3 scripts/aparture.py react --memory MEMORY FILE`. Its first line names the run. For a reaction that the reader writes in the chat, write the same text yourself, with `RUN-ID` from `RUN/run.json` or from the name of the run's folder in `MEMORY/runs`:

```
My reactions to the aparture briefing of 2026-12-24, run RUN-ID:
star 3 (2612.00003)
unstar 5 (2612.00005)
```

The words are `star`, `skip`, `knew`, `note` and `read`, and `unstar` and `unskip` to take one back. The words after a `skip` are its reason. Taking back the skip removes the reason too, and a new reason replaces the old one. A star replaces an earlier skip of the same paper, and a skip an earlier star. `react` leaves out what is already saved.

`note 3 (2612.00003): WORDS` keeps what the reader says about a paper in their own words, and `note: WORDS` what they say about the whole briefing. When they answer in the chat what the page asked, write `accept the profile edit: THE EDIT`, `decline the profile edit: THE EDIT` or `answer to "QUESTION": ANSWER`.

A star asks for more like this, and a skip for less, for the reason given. "Already knew it" means that the topic fits.

## Using it

- `python3 scripts/memory.py find MEMORY words` searches every paper ever screened, with its date, grades and reactions. `--reaction star`, `--since` and `--notes` narrow or widen it. Use it for questions such as "what did I star on streams since May", and answer with the papers and their dates.
- When a question needs what a paper says, read its notes, and say so when they are marked as unchecked.

## Learning from reactions

Before you write a briefing, list the reactions of the last 90 days: `python3 scripts/memory.py find MEMORY --reaction any --reacted-since DATE --limit 300`. The last lines of `feedback.jsonl` also hold comments on whole briefings, answers to questions and decisions on edits. Look for a pattern that the profile and the learned rules do not cover yet: three or more reactions from at least two briefings that point the same way. Then propose one edit on the page, in `edit`.

- A change of topic goes into `profile.md`. A rule about kinds of papers goes into `learned.md` under `## Selection`, one about how briefings are written under `## Writing`, and one about podcasts under `## Podcast`.
- Quote the exact sentence to change, or say what a new one says. Keep the reader's voice, and change one thing.
- Name the papers behind it.
- When the reader accepts, `react` says so. Run `python3 scripts/aparture.py apply --memory MEMORY`. It makes the edit that was accepted last and keeps the old profile.
- Do not propose an edit again that the reader declined, unless there is new evidence.

A plain statement from the reader, such as "no more simulation-only papers", is enough by itself. Save it at once as a `note:` in the reader's words, so that it is not lost if the conversation ends here. Show the edit, and make it when they agree. Write it to a file in the form of the briefing's `edit`, with `file`, `find`, `section` and `replace` (an empty `replace` removes the text in `find`), and run `python3 scripts/aparture.py change --memory MEMORY FILE`. It keeps the old profile. With `--declined`, it changes nothing and records the no. When reactions disagree with each other, ask one question on the page with two to four short answers.

## Closing out

1. Save every reaction and answer of the conversation that is not saved yet.
2. Compare what the reader said with the profile and the rules. Look for a statement that holds beyond today's papers, and for a pattern by "Learning from reactions". Show each change with its exact words and its file, and ask once whether to make them. Make the ones that the reader accepts, and record a clear no with `--declined`. Leave a change that they did not answer unrecorded. If nothing should change, say so.
3. Run `python3 scripts/aparture.py closeout --memory MEMORY --run RUN`. It checks that the folder holds the run as the reader saw it, names an edit or a question that still waits, and lists the files of the run. In a later conversation without `RUN`, run `python3 scripts/memory.py check MEMORY`.
4. With a connected drive, put the changed files back.
5. Tell the reader in one or two sentences what was saved, and where.
