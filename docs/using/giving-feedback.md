# Giving feedback

You react to papers on the briefing's page. Your reactions change how later papers are graded, and a pattern in them can lead to a proposed edit of your profile or your rules.

## Reactions to a paper

Every paper of a theme, and every paper under "Also worth knowing" and "Nearly made it", has these buttons:

| Button              | What it means                                                                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Star**            | You want more like this.                                                                                                                            |
| **Skip**            | You want less like this. Choose a reason (**Not my topic**, **Too incremental**, **Not convincing**) or write your own, because the reason is used. |
| **Already knew it** | The topic fits, and you had seen the paper. The button is there for papers that were read in full or in part.                                       |
| **Note**            | Anything that you want to say about the paper, in your own words.                                                                                   |

A star replaces a skip of the same paper, and a skip replaces a star. Press a button again to take the reaction back.

A bar at the bottom of the page counts your reactions. Click <span class="ui-action">Save</span> there to add them to the memory folder. Until then, your browser keeps them, also when you leave the page. Saving twice adds nothing twice.

## A comment on the whole briefing

Write it into the field above the page and click <span class="ui-action">Save</span>. Use it for remarks such as "too much on simulations this week" or "shorter theme introductions". Aparture reads these comments when it looks for a [change to propose](#proposed-changes).

## How reactions are used

- **Grading:** Under each new abstract, the model sees up to two earlier papers that share its vocabulary, with your reactions to them. A star on a paper with the same question or method raises the Fit of the new one by up to 1.5. A skip lowers it by up to 1.5 when your reason applies to the new paper too.
- **Writing:** The model that writes the briefing sees up to three earlier papers for each paper that was read, with the notes on them. It can say what the new paper changes.
- **Proposed changes:** See the next section.

An earlier paper that was in a briefing and got no reaction moves no grade.

## Proposed changes {#proposed-changes}

After a briefing is written, a model can look at your reactions of the last 90 days and propose one edit to your profile or your rules. This call takes place when you reacted since the last briefing and one of these conditions holds:

- One of these reactions holds words, such as a note, a comment, or the reason for a skip.
- There are at least three reactions, from at least two briefings.

The model proposes an edit when at least three reactions from at least two briefings point the same way, or when you said plainly what you want. When your reactions disagree with each other, it can ask a question with two to four answers instead. Most days bring neither.

The proposal stands near the end of the page, with the reactions that led to it. <span class="ui-action">Accept the edit</span> or <span class="ui-action">Decline</span> it, and click <span class="ui-action">Save</span>. An accepted edit changes the file at once. Your old profile moves to the earlier profiles, where you can [open it again](/using/writing-a-profile#earlier-profiles). Nothing changes without your answer, and an edit that you declined is not proposed again in the same words.

## Change something yourself

You can edit your profile and your rules at any time on the <span class="ui-action">Profile</span> page. This is the fastest way when you know what you want, such as "leave out papers that only report a benchmark". A comment changes neither text until you accept a proposal.

## Where feedback is kept

All reactions are lines of `feedback.jsonl` in your memory folder ([The memory folder](/add-ons/agent-skill#the-memory-folder)). The file is only added to. The agent skill reads the same file.

## Next

- [Writing a good profile](/using/writing-a-profile)
- [How a run works](/concepts/pipeline)
