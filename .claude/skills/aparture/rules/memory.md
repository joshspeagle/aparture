# The memory folder

One folder of plain files holds what aparture knows about the reader: the profile, the learned rules, every paper screened with its grades and reason, the notes on papers read, past briefings and every reaction. `FORMAT.md` describes each file.

Keep it outside this skill's folder, because an update replaces the skill. Use the first place that this product offers: the project or working folder, a folder in the reader's account that you can edit, or a ZIP of the folder attached to the conversation. The scripts need local files, so unpack a copy for the run. When no place lasts, give the reader the new ZIP at the end of each run and ask them to attach it next time.

## Setting up

1. Ask what the reader works on, in a few sentences, or for a link or file that shows it, such as a publication list. If they already gave you one, draft at once.
2. Draft `profile.md` in 100 to 400 words, in the first person, from what the reader told you or showed you. Name topics, methods and objects as the field names them. Separate what they work on now from what they follow, and say what to leave out.
3. Suggest the arXiv categories. Show the draft, and ask what they follow outside their own work.
4. When they agree, make the folder:

```
aparture-memory/
  config.json      {"format": 1, "categories": ["astro-ph.GA", "stat.ME"], "fullReads": 12}
  profile.md
  learned.md       the headings ## Selection, ## Writing and ## Podcast, with nothing under them
  feedback.jsonl   empty
```

The first briefing covers the newest announcement.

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

A plain statement from the reader, such as "no more simulation-only papers", is enough by itself. Show the edit, and make it by hand when they agree. Copy the old `profile.md` to `profile-history/DATE.md` first. When reactions disagree with each other, ask one question on the page with two to four short answers.
