# The memory folder

One folder of plain files holds what aparture knows about the reader: the profile, the learned rules, every paper screened with its grades and reason, the notes on papers read, past briefings and every reaction. `FORMAT.md` describes each file.

The folder is `aparture-memory` inside this skill, so the skill and its memory stay together. Every run and every reaction changes the files in it. `rules/places.md` says how a change lasts in each product, and how the web app uses the same folder.

## Finding it

`python3 scripts/memory.py place` opens the memory folder and prints its path. Use the printed path as `MEMORY`.

- **In the skill:** This folder comes first. An uploaded skill carries its past runs and notes in one packed file, and `place` unpacks it. If the skill's folder cannot be changed here, `place` makes a working copy in the folder that you work in.
- **In a folder that lasts:** When `keptAt` in the skill's `config.json` names another memory folder and it is there, `place` opens that one.
- **Elsewhere:** When the skill holds no memory, `place` looks at the folder that the reader named for the app, and then for a folder `aparture-memory` in or above the working folder and this skill's folder. `APARTURE_MEMORY_DIR` comes before all of these.

When it finds none, look where this product keeps things for the reader: this conversation, the files of the project, and the drives that are connected. Set up a new folder only when none turns up, and ask first whether the reader has one.

When `place` names a second memory folder, `python3 scripts/memory.py join MEMORY OTHER` adds the runs, notes and reactions that only `OTHER` holds to `MEMORY`. `OTHER` can also be a packed skill. It replaces nothing, and it names everything that differs or was left out. Pass that on to the reader.

## Setting up

1. Ask what the reader works on, in a few sentences, or for a link or file that shows it, such as a publication list. If they already gave you one, draft at once.
2. Draft `profile.md` in 100 to 400 words, in the first person, from what the reader told you or showed you. Name topics, methods and objects as the field names them. Separate what they work on now from what they follow, and say what to leave out.
3. Suggest the arXiv categories. Show the draft, and ask what they follow outside their own work.
4. When they agree, copy `memory-template` to `aparture-memory` in this skill's folder, or in the working folder if the skill cannot be changed here. Add `profile.md`, and put the categories in `config.json`. When the reader publishes papers, ask under which names, and add every form that arXiv shows as `"authorNames": ["Ada B. Author", "A. B. Author"]`. Their own papers then take no full read from papers by others.
5. Run `place` again. It has to print the new folder. On the reader's computer, run `python3 scripts/memory.py place MEMORY` too, so that the web app finds it. Then read `rules/places.md`, and tell the reader in one line how the memory will be kept in this product.

The first briefing covers the newest announcement.

A folder from an earlier aparture, such as `aparture-state`, has no `format` in its `config.json`. Leave that folder as it is, and make a new one with a copy of its `profile.md`, its rules in `learned.md` and its categories. Its old runs are not converted.

## Reactions

The page's button writes lines such as `skip 7 (2612.00007): Too incremental`. Save that text to a file and run `python3 scripts/aparture.py react --memory MEMORY FILE`. Its first line names the run. For a reaction that the reader writes in the chat, write the same text yourself and add `--chat`, so that the memory shows where it came from. Use `RUN-ID` from `RUN/run.json` or from the name of the run's folder in `MEMORY/runs`:

```
My reactions to the aparture briefing of 2026-12-24, run RUN-ID:
star 3 (2612.00003)
unstar 5 (2612.00005)
```

The words are `star`, `skip`, `knew`, `note` and `read`, and `unstar` and `unskip` to take one back. The words after a `skip` are its reason. Taking back the skip removes the reason too, and a new reason replaces the old one. A star replaces an earlier skip of the same paper, and a skip an earlier star. `react` leaves out what is already saved.

`note 3 (2612.00003): WORDS` keeps what the reader says about a paper in their own words, and `note: WORDS` what they say about the whole briefing. When they answer in the chat what the page asked, write `accept the profile edit: THE EDIT`, `decline the profile edit: THE EDIT` or `answer to "QUESTION": ANSWER`.

A star asks for more like this, and a skip for less, for the reason given. "Already knew it" means that the topic fits.

## Using it

- `python3 scripts/memory.py find MEMORY words` searches every paper ever screened, with its date, grades and reactions. `--reaction star`, `--since` and `--notes` narrow or widen it. When no paper holds all of the words, it lists those with some of them, and says which are missing. Use it for questions such as "what did I star on streams since May", and answer with the papers and their dates.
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
4. Keep the change, as `rules/places.md` says for this product.
5. Tell the reader in one or two sentences what was saved, and what they have to do to keep it, if anything.
