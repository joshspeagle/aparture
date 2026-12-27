# Read a briefing and react to it

A briefing is one page about the papers of one run. In the app, open it from the list on the <span class="ui-action">Daily briefing</span> page. The skill shows it in the chat, or gives you the file.

## The page

<Shot name="briefing-parts" href="/example-briefing.html" alt="An example briefing from its opening to the introduction of the first theme, with numbered marks for the opening, the line about this run, the contents, and the first theme." :width="900" :height="1470" :pins="[[7.5, 9.3], [7.5, 54.8], [7.5, 61.6], [7.5, 88.5]]">

The upper part of the example briefing. [Open the whole page](/aparture/example-briefing.html){target="_self"} to try its buttons. The papers are invented, as the line at mark 2 says, and the links to arXiv lead nowhere.

</Shot>

1. **Opening:** The headline is the day's most useful finding. The text below it covers the other themes and names the one paper to read.
2. **About this run:** This line says what was missed or failed, such as a paper whose text could not be read. It is left out when there is nothing to say.
3. **Contents:** The explained papers by theme, with their two grades. A page with one or two of them has no contents.
4. **Themes:** Papers on a shared problem stand together, after an introduction to that problem.

The page ends with these parts:

- **Also worth knowing:** Papers of which only the abstract was read, with a sentence on each.
- **Nearly made it:** The next papers in the ranking, and why each one stopped there.
- **A change I suggest, or a question for you:** One proposed edit to your profile or rules, or one question. Most days have neither.
- **Everything screened:** Every paper of the run with its grades and the reason. Search it to find out why a paper was left out.

A run without a matching paper gives a short page that says so.

## The entry of a paper

Every paper in a theme was read from its text. A very long paper can be read in part, and its entry says so.

| Part              | What it holds                                                                    |
| ----------------- | -------------------------------------------------------------------------------- |
| First sentence    | What the paper contributes                                                       |
| Main text         | The problem, the idea, the result, and the limit                                 |
| **For your work** | A specific connection to what you do, when there is one                          |
| A line below it   | The earlier reaction that brought the paper in, when there is one                |
| **How it works**  | The mechanism, in some entries, for a reader who opens it                        |
| **Full notes**    | The notes that a model wrote while it read the paper, with quotes copied from it |
| Links             | The abstract, the PDF, arXiv's web version, and alphaXiv                         |

<Shot name="briefing-paper" href="/example-briefing.html" alt="The end of an entry. A figure with a slider shows how a detection limit shifts the mean of the detected galaxies. Two paragraphs give the result and the limit. The box For your work, a line about an earlier star, the closed full notes, four links, and four buttons follow." :width="900" :height="1000">

The second half of the entry of paper 1. The skill drew this figure for the page, and its slider moves the detection limit. Pages of the app show only figures from the papers.

</Shot>

A figure of the paper appears when the paper's license allows a copy. Otherwise the page links to the figure on arXiv.

## The two grades {#grades}

Each paper has two grades from 0 to 10, and Aparture does not average them.

- **Fit** says how well the paper matches your profile. Only your core work reaches 9 or 10.
- **Strength** says how significant and well executed the work appears from its abstract, whoever reads it. Most competent work gets 4 to 6.

<Fig name="grades" alt="Forty-eight papers by Fit and Strength. Most have a Fit below 3. A dashed line at a Fit of 3 marks where the ranking starts, and one at 5 where a full read is possible. The five papers that were read have the highest Fit, from 7.4 to 9.4.">

The 48 invented papers of the example. The five red ones were read in full, because this example is set to read at most five. Fit decides which papers are ranked and read, and Strength orders papers of similar Fit.

</Fig>

## How far to trust it {#trust}

A script compares every quote with the text of its paper, and looks for the page's numbers in the notes, the abstracts, and the papers. A model also compares the briefing with its sources. A number that is attached to the wrong thing can pass [these checks](/details/run#checks), so look into a paper before you cite it.

## React to papers {#react}

The papers on the page have these buttons:

| Button              | What it means                                                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Star**            | You want more like this.                                                                                                                                |
| **Skip**            | You want less like this. Choose a reason (**Not my topic**, **Too incremental**, or **Not convincing**) or write your own, because later grades use it. |
| **Already knew it** | The topic fits, and you had seen the paper. Only papers that were read in full have this button.                                                        |
| **Note**            | Anything that you want to say about the paper.                                                                                                          |

On a page from the skill, the other papers have **Read it in full**. It asks the skill to read the paper and add its entry.

Press a button again to take the reaction back. To remove a note, clear its text. A star replaces a skip of the same paper, and a skip replaces a star.

**In the app,** click <span class="ui-action">Save</span> in the bar at the bottom. You can also write a comment on the whole briefing in the field above the page. **With the skill,** click <span class="ui-action">Copy for the chat</span> and paste the text into the chat. A page that Claude shows as an artifact can also have <span class="ui-action">Send to Claude</span>. You can always say your reactions in your own words instead.

Once they are saved, a star or a skip can still be taken back. A note, a comment, and "Already knew it" stay in the memory folder.

## What your reactions change {#effect}

- **Grades:** With each new abstract, the model also gets up to two similar earlier papers and your reactions to them. A star on a paper with the same question or method raises the Fit of the new one by up to 1.5. A skip lowers it by up to 1.5 when your reason applies to the new paper too. "Already knew it" says that the topic fits.
- **Writing:** The model that writes the briefing sees up to three similar earlier papers for each paper it explains, and can say what the new one changes.
- **Your profile and rules:** A pattern in your reactions can lead to a proposed edit.

A paper that was in a briefing and got no reaction moves no grade by itself. A new paper that changes, extends, or contradicts an earlier one can gain up to 1 in Fit, whatever your reaction was.

## Proposed edits {#proposed-changes}

After a briefing is written, a model looks at your reactions of the last 90 days. It proposes an edit when at least three reactions from at least two briefings point the same way, or when you said plainly what you want. When your reactions disagree with each other, it can ask a question instead.

<Fig name="reactions" alt="A line of five briefings from December 10 to 17. A star and a skip with the reason One object on December 10, and a star on December 14, are marked. On December 17 the briefing proposes a rule: Papers on quasar light curves count when they test a kernel. Reports of single candidates stay out.">

The reactions in the example's memory folder. The marked ones, from two briefings, led to the rule that the briefing of December 17 proposes.

</Fig>

<span class="ui-action">Accept the edit</span> or <span class="ui-action">Decline</span> it, and save or copy your answer like the other reactions. Nothing changes without your answer. The app moves your old profile to the [earlier profiles](/use/profile#earlier-profiles), and an edit that you declined is not proposed again in the same words.

You can also [change your profile or rules yourself](/use/profile) at any time, which is faster when you know what you want.

## Next

- [Write your profile and rules](/use/profile)
- [Make a podcast](/use/podcast) of a briefing
