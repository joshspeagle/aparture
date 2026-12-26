# How a run works

A run turns the new papers of your arXiv categories into one briefing. The web app, the command `node bin/aparture.mjs brief`, and a schedule all start the same code in `lib/daily/`. The [agent skill](/add-ons/agent-skill) follows the same steps and rules with scripts of its own.

Every step saves its result in the run's folder, `reports/runs/<date>/`. A run that stopped goes on from there and pays for no finished step again.

## 1. Fetch the new papers

Aparture gets every arXiv announcement since the last run, up to 30 days back. A first run gets the newest announcement alone. Papers that a run of the last 90 days screened are left out ([arXiv ingestion](/concepts/arxiv-ingestion)).

## 2. Grade every abstract {#grading}

The grading model reads each abstract in groups of about 40. It gives each paper a Fit, a Strength, and a reason of at most 15 words. The two grades stay separate, and no average is made of them.

The model sees your profile, your rules under "Selection", and the grading scales of `rules/grading.md`. Under an abstract, it also sees up to two similar earlier papers with your reactions to them. A paper that gets no grade after several tries is named on the page.

## 3. Rank and choose

The ranking model puts up to 60 papers with a Fit of 3 or higher in order, and chooses up to 12 of them to read in full. A paper needs a Fit of 5 or higher to be chosen. When the model gives no usable order, the grades decide, and the page says so.

With <span class="ui-action">Let me change the choice of papers</span>, the run waits here for you.

## 4. Read in full

Aparture downloads each chosen paper, with 15 seconds between requests as arXiv asks. It uses the text of arXiv's web version, or the text of the PDF when there is no web version or it holds too little text. The models get text and figure captions, and no images. A text over 300,000 characters is cut, and the page marks the paper as read in part.

The reading model writes notes on each paper, with at least one quote. Code looks for each quote in the paper's text. Notes without a correct quote are asked for once more, and a quote that is not in the paper is removed.

The run stops when arXiv cannot be reached for more than half of the papers, or when the model writes no usable notes on more than half. You can go on with it later.

## 5. Write

The writing model gets your profile, your rules under "Writing", the notes, the abstracts of up to 20 further papers, and earlier notes on similar papers. It writes the [parts of the page](/using/reading-a-briefing) and explains only papers that were read.

## 6. Check and correct {#checks}

Three checks look at the draft:

- **Code:** It looks for every number, quote, and arXiv ID in the sources. It also finds empty fields. Single digits without a unit are not checked.
- **A fact check:** The checking model compares the briefing with the notes and abstracts. It looks for dropped qualifiers, numbers attached to the wrong thing, claims stronger than their source, and contradictions.
- **A reading without sources:** The checking model gets the page text alone. It says for each paper what the problem, idea, result, and limit are, and quotes what it could not follow.

The writing model then corrects the fields that have a problem, in up to two rounds. What is left is settled by code. An invented quote is removed, and any other problem is named on the page under "About this run". When a check by a model fails to run, the page says that too.

## 7. Propose a change

When your recent reactions give a reason for it, the writing model proposes one edit to your profile or your rules, or asks one question ([Giving feedback](/using/giving-feedback#proposed-changes)).

## 8. Save

Aparture builds the page and saves the run in the memory folder: every paper with its grades and reason, the notes, and the briefing. Nothing is saved there before the page is built, so the next run fetches the papers of an unfinished run again.

## Which model does what

| Step                                 | Setting  |
| ------------------------------------ | -------- |
| Grade every abstract                 | Grading  |
| Rank and choose                      | Ranking  |
| Write notes on a paper               | Reading  |
| Write, correct, and propose a change | Writing  |
| The two checks by a model            | Checking |

[Model selection](/concepts/model-selection) gives the default for each provider.

## What the spending limit does

Before each call, Aparture estimates its highest cost from the length of the prompt and an allowance for the reply. The allowance is 5,000 tokens for the notes on a paper, 20,000 for the briefing and for each correction, and 10,000 for every other call. A call that could pass the limit is not sent. A reply that is longer than its allowance can still take the run past the limit by the difference.

Before the first full read, Aparture sets money aside for the briefing, one correction, and the two checks.

## Next

- [arXiv ingestion](/concepts/arxiv-ingestion)
- [Prompts](/reference/prompts)
- [The command line](/add-ons/headless-runner)
