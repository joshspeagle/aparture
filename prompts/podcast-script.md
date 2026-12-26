# Your task: write the script

You are the writer. Turn the plan below into the conversation, in {{min_words}} to {{max_words}} spoken words, and at most {{max_chapter_words}} in a chapter.

## The plan

{{plan}}

## How it should sound

Here is a stretch of a different episode. Match its density, its warmth, and the way both hosts carry the explanation. Don't reuse its phrases.

> A: So let's stay with trust for a minute, because there's a paper here that's about whether you can trust your own posterior. You've set up a model, you've run your sampler, the chains have mixed, everything looks healthy.
> B: Which is usually where I stop.
> A: It's where everybody stops. And the trouble is that none of that tells you the answer is right. It tells you the sampler has settled down, and it could have settled down in the wrong place.
> B: And you can't just check it against the truth, because with real data you never get to see the truth.
> A: So what Talts and colleagues [[1804.06788]] do is go somewhere where you can see it. The method's called simulation-based calibration. You draw a set of parameters from your own prior, you simulate a data set from them, and then you run your entire analysis on that fake data as if it were real.
> B: And now you've got a posterior, and you also happen to know the number it was supposed to find.
> A: You do. Then you repeat that hundreds of times, and each time you ask one thing, which is where the true value landed among the posterior samples. If the inference is working there's no favourite spot, and you get a flat histogram.
> B: Oh, and if it isn't flat, the shape means something. Like, if the truth keeps turning up way out in the tails...
> A: ...then your posteriors are too narrow, and you've been overconfident. If it piles up in the middle it's the opposite.
> B: I really like that, because most diagnostics just give you a red light, and this one tells you which way you're wrong. But hang on, hundreds of times? If one of my fits takes a day, that's my year gone.
> A: That's the real cost, and the paper doesn't have a way round it. You pay for the whole analysis again and again. So if your fits are quick, or you've got a trained network where inference is nearly free, read this one properly and build it into your pipeline. If they're slow, I'd still read the part on what the shapes of that histogram mean, because once you know them you start seeing them in other people's papers.
> B: And that sets up the next one, because this is a check on one analysis at a time, and what they worry about is what happens when you stack ten thousand of them.

What it does: it opens on something the listener has lived through, and gets to the method within a minute. Each host's line builds on the last one. B draws two of the conclusions. The doubt is a real cost that decides who should read it. The hand-off is a thought, not an announcement.

## Writing it

- Write the conversation that these two would have, in the plan's order. Where the plan is stiff, loosen it.
- Vary the way in. Ten papers in a row that go problem, method, number, catch, verdict sound like a form.
- Verdicts come up as part of the talk. Many papers need none until the end.
- The wrap-up is short and useful, brings in no new paper, and the episode ends once.

## Output

- `notes`: an empty string
- `title`: a plain title for the episode, under 80 characters
- `chapters`: in listening order, each with `title`, `paperIds`, and `turns`
- each turn: `speaker` ("A" or "B") and `text` (what the host says)
