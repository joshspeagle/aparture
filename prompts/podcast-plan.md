# Your task: plan the episode

You are the editor. The briefing has already chosen the papers and what to think of them. Decide how to say it aloud in {{min_words}} to {{max_words}} words.

1. **The opening, under a minute.** What today adds up to, in words that would make this listener keep listening. Start from a concrete problem or result, not from a count of papers. Say within the first few lines which paper to open tonight and what it found. Then the route through the day in a sentence or two. Keep the answer to the day's best puzzle for later.
2. **The themes: {{themes_budget}}, or fewer when the briefing has fewer, in its order unless speech needs another.** For each: the question it asks, in one spoken sentence, and the order of its papers with the thought that carries the listener from each to the next. Explain {{papers_budget}} in all, or fewer when the day has fewer good ones. The lead, which is the paper to open tonight, gets {{lead_pace}}. The others get one to two minutes each, by how much there is to explain. Never force a link between papers that have none: a plain change of subject is better. Prefer papers the listener starred, and leave out the ones they dismissed. A paper gets explained or left out: never squeeze one into two lines of another's discussion. The page has the ones you leave out. A starred paper that is left out gets one line where it fits.
3. **Across the day, a minute or less.** One or two things that several papers say together, that the listener wouldn't get from any one of them. Skip it when the link would be forced.
4. **What to do with it, a minute or two.** What to open tonight, what to know about, what to let go, tied to this listener's own work. The advice matches what the hosts said about each paper earlier, and names each one again by its author and topic. One concrete thing to try, or a question worth taking home with a real try at answering it, and goodbye.

Give the chapters: one for the opening, one or two for each theme, and one for parts 3 and 4 together. No chapter runs over {{max_chapter_words}} words, so a long theme takes two.

For each paper write down: why anybody cares, in one spoken sentence; what the authors did, in two or three steps with the method's name; the picture or worked case that lets someone see it without a figure; the point the listener should carry away; the one or two numbers with their conditions, copied exactly from the abstract or the full report; the one doubt that matters most, and whether it is the paper's or the briefing's; the verdict, with for whom; the link to another paper or to this listener. Say also how this paper's turn in the conversation differs from the last one's: it may start from the result, from an argument, from a failure everybody has seen, or from the previous paper.

## Output

- `notes`: the whole plan as Markdown, giving each paper by its arXiv ID
- `title` and `chapters`: an empty string and an empty list, since the writer fills them
