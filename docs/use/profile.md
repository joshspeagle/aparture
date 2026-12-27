# Profile, rules, and categories

Your profile says what you work on, and every paper is graded against it. Your rules say how papers are chosen and how the briefing is written, and your arXiv categories decide which papers a run looks at. All three are plain text in your [memory folder](/use/memory), so you can read and change every word.

In the app, edit the profile and the rules on the <span class="ui-action">Profile</span> page. With the skill, say what should change, or edit the files `profile.md` and `learned.md`.

## A good profile

Write one to four paragraphs, about 150 to 300 words, the way you would explain your work to a new collaborator. Full sentences about research problems work better than lists of keywords, because a model can then recognize a paper on the same problem in other words.

Give the grading model this information:

- **Your core work.** Say which topics are core and which ones you follow, because only core work reaches a [Fit](/use/briefing#grades) of 9 or 10. If you do not say it, the model takes the topics that you describe in most detail as core.
- **Methods and what you apply them to.** "Simulation-based inference for galaxy populations" separates your papers from the rest better than "statistics" or "astronomy".
- **When a neighboring paper counts.** A sentence such as "Work in machine learning is relevant when its method transfers to my data" decides many papers at the edge of your interests.
- **What to leave out.** This matters most when you share an arXiv category with a larger field, as statistics does with deep learning in `stat.ML`.

## An example

This is the example **Focused: Bayesian cosmology** of the app, and the profile of the [example briefing](/aparture/example-briefing.html){target="_self"}.

> I work on hierarchical Bayesian models for galaxy population inference in observational cosmology. Specifically, I care about methods that let us combine noisy per-object measurements (redshifts, luminosities, shapes) into population-level statements about galaxy evolution, large-scale structure, or cosmological parameters.
>
> Methodological topics I actively follow:
>
> - Hierarchical Bayes and selection-effect modelling
> - Simulation-based inference (ABC, neural density estimation, normalizing flows)
> - Gaussian processes and their kernels for astronomical time series
> - Model comparison via marginal likelihoods
>
> I also follow adjacent work in statistics and machine learning when it introduces tools that transfer to my setting (e.g. a new SBI method benchmarked on a toy problem is relevant; a new image-classification benchmark is not).
>
> Not interested in:
>
> - Pure N-body simulations or purely theoretical cosmology without an inferential contribution
> - Vision-only deep-learning papers
> - Reinforcement learning

The first paragraph states the core work, so the lists below it can be short. The app offers three more examples while your profile is empty: **Breadth: ML + statistics + astrophysics** for work across fields, **Applied machine learning**, and a **Fill-in template**. Saving an example also sets its arXiv categories when you have not chosen any.

## What to avoid

| In the profile                                         | What happens                                         | Write this                                                                             |
| ------------------------------------------------------ | ---------------------------------------------------- | -------------------------------------------------------------------------------------- |
| A list of keywords                                     | Papers that mention a word in passing get a high Fit | A sentence that names the problem and the methods                                      |
| Interests that contradict each other                   | The model has to guess which one you mean            | The condition that joins them, such as "applications to biology that need new methods" |
| "Like the papers of Alice's group"                     | The model does not know which papers you mean        | The topics of that group                                                               |
| Instructions such as "be strict" or "flag long papers" | The model can weigh them against your interests      | A [rule](#rules), or a [setting](/reference/settings)                                  |

## Rules {#rules}

Write each rule on a line of its own that starts with a hyphen, under the heading of the steps that should follow it. Use at most 12 rules under a heading.

```markdown
## Selection

- Benchmark-only papers count as adjacent work.

## Writing

- Open each theme with its main number.

## Podcast

- Keep the episode brisk.
```

| Heading       | Which steps read it                                     |
| ------------- | ------------------------------------------------------- |
| **Selection** | Grading, ranking, and the notes on papers               |
| **Writing**   | Writing and correcting the briefing, and its fact check |
| **Podcast**   | The plan and the script of a podcast                    |

In the app, the profile wins when a rule conflicts with it. In the skill, your rules come before the skill's own instructions, except for [its five commitments](https://github.com/joshspeagle/aparture/blob/main/.claude/skills/aparture/SKILL.md). For example, a rule cannot stop the skill from listing every paper that it screened.

A briefing can also [propose a rule or an edit to your profile](/use/briefing#proposed-changes) from your reactions.

## arXiv categories {#categories}

Every new paper of your categories is graded, so more categories mean a higher cost and more papers to choose from. Two or three are a good start. In the app, the menu in <span class="ui-action">Settings</span> lists them all. With the skill, say which ones you want. arXiv [describes each one](https://arxiv.org/category_taxonomy).

- **Cross-lists count.** A paper that its authors listed in a second category appears under both, and Aparture grades it once.
- **Choose single categories,** such as `stat.ME`. A whole archive such as `stat` is not accepted. <span class="ui-action">Add all</span> in the menu adds every category of an archive.
- **Some archives have no parts.** `gr-qc`, `quant-ph`, `hep-th`, and the other archives of high-energy and nuclear physics are single categories.
- **A category that you add later** starts with the last announcement that a run covered. Aparture does not go back for its older papers.

If good papers are missing, look at which categories your own recent papers are listed in, and add those.

## Earlier profiles {#earlier-profiles}

The old text is kept in `profile-history/` whenever your profile changes in the app or by an edit that you accepted. To go back in the app:

1. Choose a date under **Earlier profiles**. It is the day on which that text was replaced.
2. Click <span class="ui-action">Put it into the editor</span>.
3. Click <span class="ui-action">Save</span>. The present text then becomes an earlier profile.
