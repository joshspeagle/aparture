# How a run works

A run turns the new papers of your arXiv categories into one briefing. The app, the [command line](/reference/command-line), and a schedule start the same code. The [skill](/start/skill) follows the same instructions with scripts of its own, and the last section lists where it differs.

<Fig name="steps" alt="The eight steps of a run, one below the other: fetch, grade, rank, read, write, check, propose, and save. Bars give the number of papers in the example run at the first four steps: 48, 48, 15 and 5.">

The steps of a run, with the number of papers that the [example run](/aparture/example-briefing.html){target="_self"} had at each step.

</Fig>

Every step saves its result in a working folder, which is `reports/runs/<date>` for the app. A run that stopped continues from there and pays for no finished step again.

## 1. Fetch the new papers

Aparture gets every arXiv announcement since the last run, up to 30 days back. A first run gets only the newest announcement. [Which papers a run covers](/concepts/papers) gives the rules.

## 2. Grade every abstract {#grading}

The grading model reads the abstracts in groups of about 40. It gives each paper a Fit and a Strength. A Strength of 7 or higher needs a new idea, explanation, or result, and sound work that carries known ideas to one more case stays below it. A paper with a Fit of 5 or higher gets two sentences on each grade: the facts, and the verdict with what decided it. The other papers get a short reason for their Fit. It sees your profile, your rules under **Selection**, and [your reactions to similar papers](/use/briefing#effect).

A model can decline a group because of one abstract. The group is then halved until that paper is alone, so that the others keep their grades. A paper that gets no grade after several tries is named on the page.

## 3. Rank and choose

The ranking model puts up to 60 papers with a Fit of 3 or higher in order. Fit decides whether a paper belongs in the briefing, and Strength decides how high it stands. The model then chooses the ones to read in full, at most 12 by default. A paper needs a Fit of 6 or higher and a Strength of 7 or higher to be chosen, so a quiet day gives a short briefing. On a day without such a paper, Aparture reads the best one with a Fit of 6 or higher.

With <span class="ui-action">Let me change the choice of papers</span>, the run waits here, and you mark the papers to read yourself.

## 4. Read in full

Aparture downloads each chosen paper. It takes the text of arXiv's web version, or of the PDF when there is no usable web version. The model gets the text and the captions of figures, and no images. A text over 300,000 characters is cut, and the page marks the paper as read in part.

The reading model writes notes on each paper with at least one quote. Aparture looks for each quote in the paper's text. When no quote is correct, the notes are asked for once more. A quote that is not in the paper is removed.

The run stops when arXiv cannot be reached for more than half of the papers, or when more than half get no usable notes.

## 5. Write

The writing model gets your profile, your rules under **Writing**, the notes, the abstracts of up to 20 further papers, and earlier notes on similar papers. It explains only papers that were read.

The open part of the page takes at most 15 minutes to read, and less on a quiet day. At most eight papers get a full entry, and the others in the themes get a brief one.

## 6. Check and correct {#checks}

| Check                     | What it compares                                                     | What it finds                                                                       |
| ------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| A script                  | Numbers, quotes, and arXiv IDs with the sources                      | Those that no source holds, and empty fields. It skips single digits without a unit |
| The same script           | The length of the page and of its texts with their limits            | Texts to shorten, when the briefing is corrected                                    |
| A fact check by a model   | The briefing with the notes and abstracts                            | Dropped qualifiers, numbers on the wrong thing, claims stronger than their source   |
| A reading without sources | The page itself, read by a model that sees no sources and no profile | Passages that a new reader could not follow                                         |

The fact check takes one call for every eight papers, because a model finds more errors when it compares fewer papers at once.

The writing model corrects the passages with a problem, in up to two rounds. After each correction, the script checks the text again, and the changed texts get one more fact check. Aparture then removes any quote that is still not in its source. "About this run" names every other problem that remains, except a text or a page over its length, and every check that could not run.

## 7. Propose a change

When your recent reactions give a reason for it, the writing model proposes one edit to your profile or rules, or asks one question ([Proposed edits](/use/briefing#proposed-changes)).

## 8. Save

Aparture builds the page, and saves the grades, the notes, and the briefing in the [memory folder](/use/memory). Nothing is saved there before the page is built. If a run never finishes, the next one fetches its papers again.

## How the skill differs {#skill}

- **Model:** The model of the product that runs the skill does every step.
- **Coverage:** When arXiv's interface for lists fails, the skill can read arXiv's pages in a browser, and the app uses arXiv's search interface.
- **Spending:** The skill has no spending limit, because the product bills the work under your plan.
- **Checks:** The skill's script writes the material for the fact check and for the reading without sources, and builds no page before both are done and every remark is settled. Helpers (separate copies of the model) that have not seen the work do these checks, and they can also open the whole text of a paper. Where the product has no helpers, the model does both itself. The app has two rounds of corrections, and the page names what remains.
- **Figures:** Both show figures from the papers. The skill can also draw new ones for the page, as in the example, and it can open a paper's figure when a result stands in the figure alone.
- **Repeats:** The skill can read a finished day once more, as a run with a name of its own.
- **Afterward:** You can ask it to read one more paper and add its entry to the page.
