# Reading a briefing

A briefing is one page about the papers of one run. Open it from the list on the <span class="ui-action">Daily briefing</span> page. The [agent skill](/add-ons/agent-skill) makes pages with the same layout, and the list shows its runs too when both use one memory folder.

## The parts of the page

- **Opening:** The headline gives the day's most useful finding. The text below it summarizes the other themes and names the one paper to read. A line above the text says how many papers were screened and explained.
- **About this run:** This line appears when something was missed or failed, such as a paper whose text could not be read, or a check that still fails after the corrections.
- **Contents:** A list of the explained papers with their grades. It appears when there are more than two.
- **Themes:** Each theme has an introduction about the problem that its papers share, followed by the papers.
- **Also worth knowing:** One or two sentences on papers known from their abstracts alone.
- **Nearly made it:** The next papers in the ranking, each with the reason why it stopped there.
- **A change I suggest, or a question for you:** One proposed edit to your profile or your rules, or one question. Most days have neither ([Giving feedback](/using/giving-feedback#proposed-changes)).
- **Everything screened:** Every paper of the run with its grades and the reason for them. You can search this list to find out why a paper was left out.

On a day without a match, the page says that no paper fits your profile and lists what was screened.

## One paper

Every paper in a theme was read from its text. A paper that was read in part, because its text is very long, is marked. Its entry has these parts:

| Part              | What it holds                                                                     |
| ----------------- | --------------------------------------------------------------------------------- |
| First sentence    | What the paper contributes                                                        |
| Main text         | The problem, the idea, the result, and its limit                                  |
| **For your work** | A specific connection to what you do. It is left out when there is none           |
| **How it works**  | The mechanism, for a reader who opens it                                          |
| **Full notes**    | The notes that a model wrote while it read the paper, with quotes copied from it  |
| Links             | The abstract, the PDF, arXiv's web version, and alphaXiv                          |
| Buttons           | Star, skip, already knew it, and note ([Giving feedback](/using/giving-feedback)) |

A figure of the paper is shown when the paper's license allows a copy. Otherwise the page links to the figure on arXiv.

## Fit and Strength

Each paper has two grades from 0 to 10:

- **Fit** says how well the paper matches your profile. A paper reaches 9 or 10 on your core work alone.
- **Strength** says how significant and well executed the work appears from its abstract, whoever reads it. Most competent work gets 4 to 6.

`.claude/skills/aparture/rules/grading.md` holds the full scales, and the models get this text word for word.

## What was checked

Code compared every quote with the text of its paper, and looked for every number and arXiv ID in the sources. A model then compared the briefing with the notes and abstracts. These checks miss some errors, such as a number attached to the wrong thing, so check a paper before you cite it. [How a run works](/concepts/pipeline#checks) describes each check.

The notes come from a model as well. Code checked their quotes and nothing else.

## Older briefings

The list also holds briefings that you copied from an earlier version of Aparture. They show their old grade, one number out of 10, in the reason for each paper.

## Next

- [Giving feedback](/using/giving-feedback)
- [Generating a podcast](/add-ons/podcast) from a briefing
