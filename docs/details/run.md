# How a run works

A run turns the new papers of your arXiv categories into one briefing. The app, the [command line](/details/command-line), and a schedule start the same code. The [skill](/start/skill) follows the same instructions with scripts of its own, and the last section lists where it differs.

<Fig name="steps" alt="The eight steps of a run, one below the other: fetch, grade, rank, read, write, check, propose, and save. Bars give the number of papers in the example run at the first four steps: 48, 48, 15 and 5.">

The steps of a run, with the number of papers that the [example run](/aparture/example-briefing.html){target="_self"} had at each step.

</Fig>

Every step saves its result in a working folder, which is `reports/runs/<date>` for the app. A run that stopped continues from there and pays for no finished step again.

## 1. Fetch the new papers

Aparture gets every arXiv announcement since the last run, up to 30 days back. A first run gets only the newest announcement. [Which papers a run covers](/details/papers) gives the rules.

## 2. Grade every abstract {#grading}

The grading model reads the abstracts in groups of about 40. It gives each paper a Fit, a Strength, and a reason of at most 15 words. It sees your profile, your rules under **Selection**, and up to two similar earlier papers with your reactions to them.

A paper that gets no grade after several tries is named on the page.

## 3. Rank and choose

The ranking model puts up to 60 papers with a Fit of 3 or higher in order. It then chooses the ones to read in full, at most 12 by default. A paper needs a Fit of 5 or higher to be chosen.

With <span class="ui-action">Let me change the choice of papers</span>, the run waits here, and you mark the papers to read yourself.

## 4. Read in full

Aparture downloads each chosen paper, with 15 seconds between requests as arXiv asks. It takes the text of arXiv's web version, or of the PDF when there is no usable web version. The model gets the text and the captions of figures, and no images. A text over 300,000 characters is cut, and the page marks the paper as read in part.

The reading model writes notes on each paper with at least one quote. Aparture looks for each quote in the paper's text. When no quote is correct, the notes are asked for once more. A quote that is not in the paper is removed.

The run stops when arXiv cannot be reached for more than half of the papers, or when more than half get no usable notes.

## 5. Write

The writing model gets your profile, your rules under **Writing**, the notes, the abstracts of up to 20 further papers, and earlier notes on similar papers. It explains only papers that were read.

## 6. Check and correct {#checks}

| Check                     | What it compares                                                     | What it finds                                                                       |
| ------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| A script                  | Numbers, quotes, and arXiv IDs with the sources                      | Those that no source holds, and empty fields. It skips single digits without a unit |
| A fact check by a model   | The briefing with the notes and abstracts                            | Dropped qualifiers, numbers on the wrong thing, claims stronger than their source   |
| A reading without sources | The page itself, read by a model that sees no sources and no profile | Passages that a new reader could not follow                                         |

The writing model corrects the fields with a problem, in up to two rounds. The script checks the corrected text again, and the models do not. An invented quote is removed at the end. Any other problem that is left is named on the page under "About this run", and so is a check that could not run.

## 7. Propose a change

When your recent reactions give a reason for it, the writing model proposes one edit to your profile or rules, or asks one question ([Proposed edits](/use/briefing#proposed-changes)).

## 8. Save

Aparture builds the page, and saves the grades, the notes, and the briefing in the [memory folder](/use/memory). Nothing is saved there before the page is built. If a run never finishes, the next one fetches its papers again.

## How the skill differs {#skill}

- **Model:** The model of your chat product takes every step.
- **Coverage:** When more than three announcements wait, the skill asks whether to cover all of them. It can fall back to a browser, where the app falls back to arXiv's search interface.
- **Spending:** It has no spending limit, because it uses your subscription.
- **Checks:** A script checks the quotes and numbers before it builds the page. Then helpers that have not seen the work compare the page with the notes and read it as new readers. Where the product has no helpers, the model does both itself.
- **Figures:** Both show figures from the papers. The skill can also draw new ones for the page, as in the example.
- **Afterward:** You can ask it to read one more paper and add its entry to the page.

## The principles behind it {#principles}

1. **Your memory is text that you can read.** The models that judge and write get your profile and the rules for their step word for word. Aparture stores no hidden weights or embeddings of your interests.
2. **You decide.** Your profile and rules change only through you.
3. **Most of the cost goes to relevant papers.** A model reads every abstract, and only the best papers in full. Each step has its own model.
4. **Claims can be checked.** The writing model may state only what follows from the text or the abstract of a paper. The page names each problem that the checks found and the corrections did not solve.
5. **Every paper gets a reason.** The page lists what was left out and why.
6. **arXiv's servers are shared.** Requests run one after another, at the pace that arXiv asks for.
7. **Files stay on your computer.** The texts that a model needs go to the provider that you choose. In a chat product, they go to that product.
8. **The skill and the app share one set of instructions.** The app gives its models the skill's own text on grading, reading, and writing.

## Next

- [Which papers a run covers](/details/papers)
- [Settings and models](/details/settings)
- [Change Aparture's instructions](/details/prompts)
