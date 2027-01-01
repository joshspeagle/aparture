---
prev: false
---

# Read a briefing and react to it

A briefing is one page about the papers of one run. In the app, open it from the list on the <span class="ui-action">Daily briefing</span> page. The skill shows it in the chat, or gives you the file.

## The page

<Shot name="briefing-parts" href="/example-briefing.html" alt="An example briefing from its opening to the overview, with numbered marks for the opening, the line about this run, and the overview, which gives each paper in one sentence with its grades and the buttons Star and Skip." :width="900" :height="1470" :pins="[[7.5, 7.0], [7.5, 49.4], [7.5, 58.6]]">

The upper part of the example briefing. [Open the whole page](/aparture/example-briefing.html){target="_self"} to try its buttons. The papers are invented, as the line at mark 2 says, and the links to arXiv lead nowhere.

</Shot>

1. **Opening:** The headline is the day's most useful finding. The text covers the other themes and ends with the one paper to read. The line above it also gives the number of papers from days that an earlier briefing covered without them, when there are any.
2. **About this run:** This line says what was missed or failed, such as a paper whose text could not be read. It is left out when there is nothing to say.
3. **In brief:** This overview gives every explained paper in one sentence, with its two grades, and you can star or skip a paper right there. Each theme has a color that it keeps through the page. On a wide screen, a list of contents also stays beside the text, marks where you are, and shows what you starred or skipped. On a phone, the bar at the bottom opens that list from anywhere.
4. **Themes:** Each theme introduces a problem and then explains the papers that address it.

The page ends with these parts:

- **Also worth knowing:** Papers of which only the abstract was read, with a sentence on each.
- **Nearly made it:** The next papers in the ranking, and why each one stopped there.
- **A change I suggest, or a question for you:** One proposed edit to your profile or rules, or one question. Most days have neither.
- **Your profile:** The profile and rules that the papers were graded against, and a field for what should change. The line under the headline leads there. Anyone who gets the page can read your profile too. A page that the app makes again from the memory folder leaves this part out, because your profile can have changed since.
- **Everything screened:** Every paper of the run with its grades and the reasons. Search it to find out why a paper was left out.

A run without a matching paper gives a short page that says so.

## The entry of a paper

Every paper in a theme was read from its text. A very long paper can be read in part, and its entry says so. The entry says what the paper contributes, and then explains the problem, the idea, the result, and the limit. Links at the end lead to the abstract, the PDF, arXiv's web version, and alphaXiv (a site where readers discuss arXiv papers). Star, Skip and the two grades stand with the summary at its top. An entry can also have these parts:

- **Opinion:** a paragraph with the writer's own judgment, set apart from what the paper says.
- **Side note:** something beside the argument, such as an earlier paper. On a wide screen it stands in the margin.
- **For your work:** what the paper changes for one named piece of your own work, such as a package or a paper. Most entries don't have it.
- **A line below it:** the earlier reaction that brought the paper in.
- **How it works:** the mechanism, for a reader who wants it.
- **Full notes:** the notes that a model wrote while it read the paper, with quotes copied from it.

<Shot name="briefing-paper" href="/example-briefing.html" alt="The end of an entry. A figure with a slider shows how a detection limit shifts the mean of the detected galaxies. Two paragraphs give the result and the limit. A line about an earlier star, four links, and the closed full notes follow." :width="900" :height="1000">

The second half of the entry of paper 1. The skill drew this figure for the page, and its slider moves the detection limit.

</Shot>

A figure of the paper appears when the paper's license allows a copy. Otherwise the page links to the figure on arXiv. The skill can also draw figures, and the app cannot. When the app shows a briefing that the skill made, each drawing's title appears with a remark that the drawing is only on the skill's page.

## The two grades {#grades}

Each paper has two grades from 0 to 10, and Aparture does not average them. Open the grades under a paper's title to see what each number means and why the paper got it.

- **Fit** says how well the paper matches your profile. Only your core work reaches 9 or 10.
- **Strength** says how much the paper adds to what is known, and how well that is supported, as far as its abstract shows. It does not depend on your profile. A 7 needs a new idea, explanation, or result. Sound work that carries known ideas to one more case gets 4 to 6.

<Fig name="grades" alt="Forty-eight papers by Fit and Strength. Most have a Fit below 3. A dashed line at a Fit of 3 marks where the ranking starts, and lines at a Fit of 6 and a Strength of 7 enclose the papers that can be read in full. The five papers that were read have the highest Fit, from 7.4 to 9.4.">

The 48 invented papers of the example. The five red ones were read in full, because this example is set to read at most five. A full read needs both grades, and among those papers the stronger one comes first.

</Fig>

## How far to trust it {#trust}

A script compares every quote with the text of its paper, and looks for the page's numbers in the notes, the abstracts, and the papers. A model also compares the briefing with its sources. [These checks](/concepts/run#checks) can miss a correct number that describes the wrong quantity, so read the paper before you cite it.

## React to papers {#react}

The papers on the page have these buttons. On a phone or in a narrow window, a bar at the bottom also has **Star** and **Skip** for the paper in view, with **Back** and **Next** to move between papers.

| Button              | What it means                                                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Star**            | You want more like this.                                                                                                                                |
| **Skip**            | You want less like this. Choose a reason (**Not my topic**, **Too incremental**, or **Not convincing**) or write your own, because later grades use it. |
| **Already knew it** | The topic fits, and you had seen the paper. Only papers that were read in full have this button.                                                        |
| **Note**            | Anything that you want to say about the paper.                                                                                                          |

On a page from the skill, the other papers have **Read it in full**. It asks the skill to read the paper and add its entry.

Press a button again to take the reaction back. To remove a note, clear its text. A star replaces a skip of the same paper and removes its reason, and a skip replaces a star.

Under **Your reactions**, near the end of the page, are the list of what you pressed and a field for a comment on the whole briefing. **In the app,** click <span class="ui-action">Save</span>. **With the skill,** click <span class="ui-action">Copy for the chat</span> and paste the text into the chat. On a page that Claude published, <span class="ui-action">Send to Claude</span> can do both steps. The bar and the contents have the same button. It shows how many reactions it copies or sends, which includes earlier ones. In the app, it shows how many new ones it saves. Until you save or send them, reactions stay in the browser where you pressed them. You can also say your reactions in your own words. When you are done, say "close this out". The skill saves what is left, proposes changes to your profile and rules for you to accept, and checks that the memory folder holds everything.

You can take back a star, or a skip with its reason, after you save it. A saved note, comment, or "Already knew it" stays in the memory folder.

## What your reactions change {#effect}

- **Grades:** With each new abstract, the model also gets up to two similar earlier papers and your reactions to them. A star on a paper with the same question or method raises the Fit of the new one by up to 1.5. A skip lowers it by up to 1.5 when your reason applies to the new paper too. "Already knew it" says that the topic fits.
- **Writing:** The model that writes the briefing sees up to three similar earlier papers for each paper it explains, and can say what the new one changes.
- **Your profile and rules:** A pattern in your reactions can lead to a proposed edit.

If you do not react to a paper, it does not change the grades of similar papers by itself. A new paper that changes, extends, or contradicts an earlier one can gain up to 1 in Fit, whatever your reaction was.

## Proposed edits {#proposed-changes}

After a briefing is written, a model looks at your reactions of the last 90 days. It proposes an edit when at least three reactions from at least two briefings point the same way, or when you said plainly what you want. When your reactions disagree with each other, it can ask a question instead.

<Fig name="reactions" alt="A line of five briefings from December 10 to 17. A star and a skip with the reason One object on December 10, and a star on December 14, are marked. On December 17 the briefing proposes a rule: Papers on quasar light curves count when they test a kernel. Reports of single candidates stay out.">

The reactions in the example's memory folder. The marked ones, from two briefings, led to the rule that the briefing of December 17 proposes.

</Fig>

<span class="ui-action">Accept the edit</span> or <span class="ui-action">Decline</span> it, and save or copy your answer like the other reactions. Nothing changes without your answer. The app moves your old profile to the [earlier profiles](/use/profile#earlier-profiles), and an edit that you declined is not proposed again in the same words.

You can also [change your profile or rules yourself](/use/profile) at any time, which is faster when you know what you want.
