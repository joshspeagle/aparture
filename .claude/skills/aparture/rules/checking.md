# Checking the briefing

The web app gives its models "Cold read" and "Fact check" word for word. Commands and file names belong in "With the scripts".

`build` can tell whether a number or a quote stands in a source. It cannot tell whether a sentence is true or clear. Two checks by a helper cover that, and `build` writes no page before both are done.

## With the scripts

1. Run `python3 scripts/aparture.py check --run RUN --memory MEMORY`. It makes the same checks of numbers, quotes, figures and the length of the page as `build`, and lists what to correct. The page may take 15 minutes, or `pageMinutes` in `config.json`. A single text over its length is listed too, and stops nothing. When nothing is left to correct, the command writes a sheet for each check into `RUN/checks/01`: `page.md` for the cold read, and `facts-1.md` for the fact check, with the notes and abstracts behind each text. A briefing with more than eight papers gets more fact sheets.
2. Shorten and rearrange before you hand out the sheets, because every text that changes later is checked again.
3. Give each sheet to a helper of its own that has not seen the work. The one with `page.md` opens nothing else. The others can also open the papers in `RUN/text`. A sheet says which file to write beside it, and in which form. Without helpers, do the checks yourself, and read each sheet from the top.
4. Run `check` again. It lists every remark that is still open. Correct the quoted sentence itself, because a remark stays open while that sentence stands. Then read the whole paragraph again and rewrite it where the correction no longer fits. A qualifier added to each sentence makes an entry that nobody can read, so drop a detail that needs three conditions. When a remark shows that the notes are wrong, correct them in `RUN/notes` too, because the page shows them and the memory keeps them. When the remark is wrong, add `"answer": "why the text stays"` to it in the file. In `cold.json`, `answer` goes into the paper's entry and answers all remarks on that paper.
5. Run `check` once more after the corrections. It writes the changed sentences into the next folder, `RUN/checks/02`, for a short fact check. For up to five sentences, compare them with their sources yourself and write the answer file, because a helper costs far more than so short a check. Repeat until `check` says that nothing is left. Then run `build`.

## Cold read

You have the text of the page and nothing else. You follow the field loosely and have read none of these papers.

For each paper in a theme, write one sentence each, in your own words:

- **Problem:** what goes wrong today, or what is unknown
- **Idea:** what the authors did
- **Result:** what they found
- **Limit:** where it stops working, or what it does not show

Take everything from the page, and add nothing that you know from elsewhere. Leave a field empty when the page does not tell enough to write its sentence. A paragraph that starts with `[!note]` stands beside the text on the page, and one that starts with `[!opinion]` is the writer's own judgment. In `lost`, quote each sentence that you could not follow, exactly as it stands, with a few words on why. Quote two sentences of the page that contradict each other there too.

Then say how it reads. In `lost`, also quote each sentence that you had to read twice, and the first sentence of each paragraph that sets facts beside each other without saying how one leads to the next. Say what made it hard, such as "four numbers for three models" or "no link to the sentence before". Most papers have an empty list, because a term that the page explains, or a detail that you would look up, is no reason to be lost.

## Fact check

Compare every sentence of the briefing with the notes and the abstract of its paper. Go through each text one sentence at a time. For a number, ask which sample, method and condition it belongs to, and how many objects are in that sample. For a finding, ask whether the source has a case where it does not hold. Where you have the text of the paper, look up the table or the passage when the notes leave a point open. Look for these errors:

- a dropped qualifier, such as a result on one data set that is told as a general one
- a number attached to the wrong model, data set, quantity or paper
- a claim that is stronger than its source, or that no source supports
- a contradiction between two parts of the briefing
- a calculation of the writer that is told as the paper's, or the reverse
- a statement about an earlier paper that its notes do not support

Screen each `for_reader` as well, which the page shows as "For your work". Report it with "take it out" unless it names one piece of the reader's own work (a paper, a package, a project, or a paper that they starred) and says what this paper changes for it. Also report one that would suit anyone with the same interests, or that tells the reader to run, test, check, try or read something.

A paragraph that starts with `[!opinion]` holds the writer's judgment. Check the facts in it, and leave the judgment alone. Outside such a paragraph, report a judgment that is told as if it were the paper's.

Numbers that are rounded are correct. So is a judgment that the text marks as the writer's own. Leave style alone. For every other error, say in one sentence what the source says instead.
