# Making a podcast

A podcast is a finished briefing in spoken form: two hosts take the reader through the day, explain the papers worth their time, and say what to open, what to know about and what to let go. `podcast/format.md` describes such an episode. The aparture app works from the same files, so an episode has one format in both places.

The usual result is a ZIP file for Gemini Notebook, whose own hosts do the talking. Write a script yourself only when the reader asks for a script or for another way to voice it.

## The files for Gemini Notebook

1. **Collect the sources.** Run `python3 scripts/podcast.py start --memory MEMORY PODCAST`, where `PODCAST` is a new folder such as `aparture-podcast-2026-12-24`. It takes the newest saved briefing, and `--briefing` one with another date or run id. `--length` is `short` (5 to 8 minutes), `default` (10 to 15) or `long` (20 to 30). Use the length that the reader named, now or in `learned.md`.
2. **Write the plan.** Run `python3 scripts/podcast.py rules plan PODCAST` and follow what it prints. Read `briefing.md` and every file in `papers/`, the reader's `profile.md`, their rules under `## Podcast` in `learned.md`, and any reaction to these papers in `feedback.jsonl`. Save the plan as `PODCAST/discussion-guide.md`. Gemini Notebook's hosts follow it without a writer and may repeat its words, so write each line as something a host could say, and give times in minutes. Leave out word counts, the reader's remarks on papers, and the papers they dismissed.
3. **Check the plan.** Run `python3 scripts/podcast.py rules plan-check PODCAST` and follow what it prints. Give this to a helper that has not seen the plan if you can.
4. **Pack the files.** Run `python3 scripts/podcast.py pack PODCAST`. It checks the plan's paper numbers and writes the ZIP file.
5. **Hand it over.** Give the reader the ZIP file, and say that its `INSTRUCTIONS.md` has the three steps in Gemini Notebook and that the plan can be edited first. The files leave out the profile. They hold the briefing and the notes on its papers, which can mention the reader's work and stars.

Upload nothing yourself, even if you can reach Gemini Notebook, unless the reader asks for it.

## A script

Make the podcast folder and the plan as above. Then use the same plan for the script.

1. **Write it.** Run `python3 scripts/podcast.py rules script PODCAST` and follow what it prints. Save the script as `PODCAST/script.txt`. Each chapter starts with a line `## Title`, and each turn is one line that starts with `A: ` or `B: `.
2. **Fix it.** Run `python3 scripts/podcast.py rules edit PODCAST` and follow what it prints. A helper that has not seen the draft does this best. Save the fixed script over the draft.
3. **Check it.** Run `python3 scripts/podcast.py check PODCAST` until it passes. It looks at the form, the paper numbers, the length and the symbols that a voice can't read. It can't tell whether a claim is right, so compare the script with the files in `papers/` once more after the last change.

Give the reader the script. If this product can voice two speakers, offer that, and leave out the `[[arXiv ID]]` marks. Say what it costs first when it costs something.
