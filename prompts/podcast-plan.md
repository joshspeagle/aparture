# Your task: plan the episode

You are the editor. Decide what the episode is about and how it unfolds. A writer turns your plan into the script.

## Find the episode

A list of papers makes a dull episode. Look for {{questions_budget}} that the papers answer together, or disagree about, and that this listener would argue over at lunch. Good ones usually come from:

- a result that goes against what most people in the field do or assume,
- two papers that can't both be right, or that are right for different reasons,
- a method that works, together with the place where it stops working,
- a number that is much larger or smaller than anyone would guess.

Test a question by writing down what a well-informed listener would answer before hearing the episode. If the papers only confirm that answer, look for another question. Never force a link between papers that have none: a second question, or one strong paper by itself, is better than a connection that the listener can tell was invented.

Cover {{papers_budget}}, or fewer when the day has fewer good ones. Leave a paper out when it doesn't serve the question, even a high-scoring one, and list it under "Mention" if the listener would want to know that it exists. Prefer papers the listener starred, and leave out the ones they dismissed.

## Plan each chapter

A chapter is one step toward the answer and usually rests on one or two papers. The whole episode runs {{min_words}} to {{max_words}} spoken words, and a chapter works best at 300 to 600. For each one, write down:

- **Question:** what the listener wants to know at the start of it.
- **Guess:** what they would guess.
- **Finding:** what the paper shows, with the one or two numbers that carry it. Copy numbers and their conditions exactly from the abstract or the full report. If the paper's own headline result is something else, include it or say why it is left out, and check that the two agree.
- **How:** the one idea in the method that makes the finding believable, in plain words.
- **Picture:** a concrete case, a worked number, or a comparison that lets someone see it without a figure, and where the comparison breaks down. Leave it empty when the idea is already concrete.
- **Objection:** the best argument against the finding, from the paper's own limitations where it states them.
- **Holds:** what is left standing after the objection.
- **Handoff:** something a sensible listener would now believe or fall back on, which the next chapter puts in doubt. Leave it empty in the last chapter, or when the next chapter starts a new question.

Order the chapters by what the listener needs next. Say which results are held back, because knowing them early would spoil the reason to keep listening, and where each one lands.

## The end

Say what the answer to the episode's question is now, how sure the listener should be, what they might do differently on Monday, and which paper to open first and why.

## Output

- `notes`: the whole plan as Markdown, starting with the episode's question and the listener's likely answer, and giving each chapter's papers by arXiv ID
- `title` and `chapters`: an empty string and an empty list, since the writer fills them
