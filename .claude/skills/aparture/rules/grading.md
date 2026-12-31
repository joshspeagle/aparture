# Grading

The web app gives its models "Grades", "Ranking" and "Choosing" word for word. Commands and file names belong in "With the scripts".

## With the scripts

1. Read `profile.md` and `learned.md` in the memory folder.
2. Grade every abstract by "Grades", and one marked "by the reader" like any other. Write one file per group, `RUN/grades/01.json` and so on, with the paper number, Fit, Strength, the reason for Fit and the reason for Strength of each paper:

   ```json
   [
     [
       "2612.00001",
       8.5,
       6.0,
       "Bayesian isochrone fitting for clusters; core stellar work",
       "Tested on 40 clusters against known ages, but one model grid"
     ],
     ["2612.00002", 1.5, 5.5, "Simulation of halo gas; no inference or stellar content", ""]
   ]
   ```

3. Run `python3 scripts/aparture.py shortlist --run RUN`. It checks that every paper has one grade or stands in `RUN/ungraded.json` ("When a model declines a group" in `rules/helpers.md`), and prints up to 60 papers with a Fit of 3 or higher, in random order. The 30 with the highest grades come with their abstracts. `RUN/shortlist.md` holds the same text. When a tool cuts the output, read that file to its end before you rank. Rank those 30 from the abstracts. It lists the reader's own papers (`authorNames` in `config.json`) apart from the ranking. Read none of them in full.
4. Put those in order by "Ranking", and choose by "Choosing". `fullReads` in `config.json` is the most papers to read in full.

## Grades

Under most abstracts stand one or two earlier papers that share their vocabulary, with what the reader did with them. Give each paper two grades from 0.0 to 10.0 with one decimal place. Do not average them, and do not let one influence the other.

**Fit**: how well the paper matches the profile.

- 9 to 10: directly addresses the profile's core research
- 7 to 8: strong overlap with the stated interests
- 5 to 6: moderate connection
- 3 to 4: weak or peripheral connection
- 0 to 2: little or no connection

**Strength**: how significant and well executed the work appears, whoever reads it.

- 9 to 10: likely to be remembered as a landmark in its field
- 7 to 8: a significant advance in method, or a major result with clear impact
- 5 to 6: competent work with standard approaches
- 3 to 4: incremental work with limited novelty
- 0 to 2: poorly executed or flawed

Guidance:

- A paper reaches 9 or 10 on the reader's core work alone. Topics that they also work on reach about 8, and topics that they follow reach about 7. A topic they are less interested in stays below 2 unless its method carries over.
- Many profiles don't say which topics are core. Then take the topics that the profile describes in most detail as core, and say in the reason which topic matched.
- When a paper touches topics of two levels, the higher one applies.
- When a paper matches a topic and also something the profile leaves out, the exclusion applies, unless its method is new.
- A paper that shares the reader's method alone has a Fit of 5 to 7.5 when the method is its contribution. A paper that uses the method as a tool stays below 5.
- A general taste in the profile, such as "papers that say when a method fails", moves Fit by at most 1.
- Ground Fit in the topics, methods and objects that the profile names. A paper from a fashionable area that the profile does not name has low Fit.
- When an abstract is ambiguous, grade the most likely reading, and say in the reason what is unclear.
- Most competent work has a Strength of 4 to 6, so a narrow range is normal. Abstracts often sound stronger than the papers are. Do not judge by the authors' names.
- Compare the papers in a group with each other before you settle the grades. The order of a group carries no information.

### Earlier papers

An earlier paper can move a grade when it answers the same question or uses the same method as the new one. Shared words alone are not enough, so compare the two before you use it.

- A star on such a paper raises Fit by up to 1.5. A skip lowers it by up to 1.5 when the reader's reason applies to the new paper as well.
- "Changed YES to MAYBE" and the like are the reader's corrections of an earlier filter. Lowering a paper counts as a mild skip and raising it as a mild star, each worth up to 1.
- "Already knew" says that the topic fits.
- "In a briefing" without a reaction says nothing about what the reader thought. It moves no grade.
- When the new paper changes, extends or contradicts the earlier one, raise Fit by up to 1, whatever the reaction was.
- Strength never moves because of an earlier paper.
- A correction carries no reason, so use it only when the two papers are close in question and method.
- When an earlier paper moved the grade, name it in the reason with the date of the reaction: "Extends the distance estimator starred on 2026-12-20 (2612.00004)".
- Older runs graded on another scale. Learn the reader's taste from reactions, and ignore old numbers.

### The reasons

Give each paper a reason for its Fit, of at most 15 words, that names the part of the profile the paper does or does not match. Give each paper with a Fit of 5 or higher a reason for its Strength too, of at most 20 words. It names what in the abstract earns the grade and what holds it down, such as "Proves the rate and tests it on 35 data sets, but against weak baselines". Leave that one empty for the other papers. The reader opens both from the grades of a paper, so write them for the reader.

## Ranking

Put the best papers in order, from the one this reader would most want to read.

- Fit comes first. Use Strength to order papers of similar Fit.
- The groups were graded separately, so correct the order wherever a direct comparison disagrees with the grades.

## Choosing

Read in full from the top of the ranking, up to the most papers allowed. When the top papers are all on one topic, pass over the weakest of them for the best paper on another topic. Each of those papers gets a place in a theme. Aim for 10 to 15, and stop earlier when Fit falls below 5, because a quiet day should give a short briefing. The next papers in the order are for "Also worth knowing" and the near misses.

At least two of the papers read in full should match no paper that the reader has starred, skipped or corrected, when two such papers have a Strength of 7 or higher and a Fit of 5 or higher. Ratings pull the choice toward what the reader already follows, and these papers show what lies beside it.
