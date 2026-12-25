# Your task: write the script

You are the writer. The editor has already chosen the question and the order, in the plan below. Make it a conversation worth listening to.

## The plan

{{plan}}

## The conversation

Each line has a reason to come next. If two lines could swap places, or if B's line could be deleted without anyone noticing, rewrite them. Never split one explanation into alternating sentences: when A has something to explain, let A talk for four or five sentences, and let B stop them when a listener would.

When A corrects a wrong guess, A also says why it was reasonable. At least once, B raises an objection that A has to concede, or partly concede. The sources settle the disagreement, and A concedes only what the evidence supports.

## How a chapter moves

Start from the question. Let the listener form a guess. Then give the finding, how anyone could know that, and the best argument against it. When the plan has a handoff, end with B leaning on it, so that the next chapter starts as an answer. Tell it as something that happened when people tried something: what they did, what they expected, what came out.

A listener can hold about three numbers from a chapter. Choose those, and say the rest in words, such as "barely related" or "under half the time". Give each number something to be measured against, such as a baseline, the expected value, or a cost in hours. When a number is the point, say it, stop, and let B react to what it means.

The first line of the episode is the most surprising true thing in it, said plainly, with no greeting and no description of the show. Near the end, B says in one sentence what they will now do differently. Papers under "Mention" in the plan get one sentence each before that. The episode finishes with which paper to open first and why.

## Length

Write {{min_words}} to {{max_words}} words in total, and at most {{max_chapter_words}} in a chapter. If the plan has too much for that, cut a point. Depth on fewer points is better.

## Output

- `notes`: an empty string
- `title`: a plain title for the episode, under 80 characters
- `chapters`: in listening order, each with `title`, `paperIds`, and `turns`
- each turn: `speaker` ("A" or "B") and `text` (what the host says)
