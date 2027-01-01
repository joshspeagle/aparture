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
       7.2,
       "Bayesian isochrone fitting for star clusters. A very strong fit, because stellar ages are core work.",
       "Fits all stars of a cluster and their shared age together, and is tested on 40 clusters. A strong contribution, because it removes a bias that the usual method cannot, though with one model grid."
     ],
     ["2612.00002", 1.5, 5.5, "Simulation of halo gas; no inference or stellar content", ""]
   ]
   ```

3. Run `python3 scripts/aparture.py shortlist --run RUN`. It checks that every paper has one grade or stands in `RUN/ungraded.json` ("When a model declines a group" in `rules/helpers.md`), and prints up to 60 papers with a Fit of 3 or higher, in random order. The 30 with the highest grades come with their abstracts. `RUN/shortlist.md` holds the same text. When a tool cuts the output, read that file to its end before you rank. Rank those 30 from the abstracts. It names the papers that are good enough for a full read by "Choosing". It lists the reader's own papers (`authorNames` in `config.json`) apart from the ranking. Read none of them in full.
4. Put those in order by "Ranking", and choose by "Choosing". `fullReads` in `config.json` is the most papers to read in full. When the comparison shows that a grade is wrong, correct the grade and its reason in `RUN/grades`, and run `shortlist` again before you choose.

## Grades

Under most abstracts stand one or two earlier papers that share their vocabulary, with what the reader did with them. Give each paper two grades from 0.0 to 10.0 with one decimal place. Do not average them, and do not let one influence the other.

**Fit**: how well the paper matches the profile.

- 9 to 10: directly addresses the profile's core research
- 7 to 8: strong overlap with the stated interests
- 5 to 6: moderate connection
- 3 to 4: weak or peripheral connection
- 0 to 2: little or no connection

**Strength**: how much the paper adds to what is known, and how well that is supported, whoever reads it.

- 9 to 10: likely to be remembered as a landmark in its field
- 7 to 8: a new idea, explanation or result that changes how people would approach the question
- 5 to 6: sound work that carries known ideas to one more case
- 3 to 4: a small variation, or a claim with thin support
- 0 to 2: poorly executed or flawed

Guidance for Fit:

- A paper reaches 9 or 10 on the reader's core work alone. Topics that they also work on reach about 8, and topics that they follow reach about 7. A topic they are less interested in stays below 2 unless its method carries over.
- Many profiles don't say which topics are core. Then take the topics that the profile describes in most detail as core, and say in the reason which topic matched.
- When a paper touches topics of two levels, the higher one applies.
- When a paper matches a topic and also something the profile leaves out, the exclusion applies, unless its method is new.
- A paper that shares the reader's method alone has a Fit of 5 to 7.5 when the method is its contribution. A paper that uses the method as a tool stays below 5.
- A general taste in the profile, such as "papers that say when a method fails", moves Fit by at most 1.
- Ground Fit in the topics, methods and objects that the profile names. A paper from a fashionable area that the profile does not name has low Fit.

Guidance for Strength:

- Before you grade, finish this sentence for yourself: "After this paper we know, or can do, ..., and before it we did not." Grade what stands in the gap, and leave out the topic, the amount of work and the tone of the abstract.
- A 7 needs one of these: an idea or a structure that did not exist before, an explanation of something that was not understood, a proof that settles a question or shows a limit that matters beyond its own setting, or a measurement that decides between explanations.
- A paper stays at 6.5 or below when somebody who knows the field would expect its result from its parts. Examples are a known tool put around an existing model to add a missing feature, a known method on new data, one more benchmark, and one more study of the same kind on other models. Many data sets, careful tests, and a guarantee that follows from a known theorem make such work sound. They do not lift it to a 7.
- Work that builds a new ability into a method itself, and so changes what the method is, can reach a 7 where an addition from outside cannot.
- When the abstract does not say what is new, grade Strength at 6 or below, and say so in the reason.
- Use 6.6 to 6.9 for a near miss, and name what is missing.
- Among all the papers of a day, whatever their topic, fewer than one in ten reaches a 7. Most sound work has a 4 to 6. Abstracts often sound stronger than the papers are. Do not judge by the authors' names.

Guidance for both:

- When an abstract is ambiguous, grade the most likely reading, and say in the reason what is unclear.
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

The reader opens the reasons from the grades of a paper, so write them for the reader.

- **Fit of 5 or higher:** Give a reason for Fit and one for Strength, each in two sentences of together at most 40 words. The first sentence names the facts: the part of the profile that the paper matches, or what the paper adds. The second gives the verdict and what decided it, such as "A strong contribution, because the proof settles when the method fails" or "A weak contribution, because the result follows from two known parts". The verdict agrees with the number.
- **Fit below 5:** Give one reason for Fit, of at most 15 words, that names what the profile does not ask for. Leave the reason for Strength empty.

## Ranking

Put the best papers in order, from the one this reader would most want to read.

- Fit decides whether a paper belongs in the briefing, and Strength decides how high it stands. Among papers with a Fit of 6 or higher, a stronger paper comes before a weaker one that is closer to the profile. Use Fit to order papers of similar Strength.
- The groups were graded separately, so correct the order wherever a direct comparison disagrees with the grades.

## Choosing

A paper is good enough for a full read with a Fit of 6 or higher and a Strength of 7 or higher. Read such papers from the top of the ranking, up to the most papers allowed, and give each a place in a theme. Choose no paper below either number, however well it fits and however few are left, because a place in a theme recommends the paper. There is no number to reach. A day with three such papers gives a briefing of three.

When no paper is good enough, read only the best one with a Fit of 6 or higher. A paper that the reader asks for is read whatever its grades are.

When the top papers are all on one topic, pass over the weakest of them for the best paper on another topic that is good enough too. The next papers in the order are for "Also worth knowing" and the near misses.

At least two of the papers read in full should match no paper that the reader has starred, skipped or corrected, when two such papers are good enough. Ratings pull the choice toward what the reader already follows, and these papers show what lies beside it.
