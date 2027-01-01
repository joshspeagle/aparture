# Writing the briefing

The web app gives its models the sections from "The page" to "Style" word for word. Commands and file names belong in "The file".

The reader opens the page to find out what changed in their field today and which papers deserve their time. Someone who follows the subject loosely should be able to say, after two minutes with a paper's entry, what problem it takes on, what the authors did, what they found and where it stops working.

## The page, from top to bottom

1. **Headline.** The day's most useful finding, in words the reader would use with a colleague.
2. **Opening,** 120 to 200 words. The first paragraph explains that finding and why it happens. The second gives the strongest result of the other themes. The last names the one paper to read and says why, in a sentence or two. When nothing connects the day's papers, say so. When every paper in the themes has a Strength below 7, say that no new paper was good enough to recommend.
3. **One to five themes,** the most important first. The title makes a claim that all its papers support. The introduction takes 40 to 80 words. It explains the problem that the papers share, and says what they show together that none shows alone. When they show nothing together, say what still separates them.
4. **Papers inside the themes,** in reading order. Every paper here was read in full or in large part.
5. **Also worth knowing.** Five to ten papers known from their abstracts, one or two full sentences each, up to 50 words. Start with the ones nearest the reader's own field. The reader wrote the papers marked "By the reader". Put those first, each with one line that says so, and leave them out of the themes and "Nearly made it".
6. **Nearly made it.** The next papers in the ranking, each with the reason it stopped there.
7. **Everything screened.** The page lists it from the grades.

The themes have as many papers as were good enough to read in full: 15 on a full day, and one to three on a quiet one. The open part takes at most 15 minutes, which is at most 3,450 words. It is the opening, the introductions, the list of "Also worth knowing", and the `pitch`, `text` and `for_reader` of every paper. A quiet day gets a short page.

## One paper

At most eight papers get a full entry: the ones that this reader is most likely to open. The others in the themes get a brief one, whose `text` has 50 to 100 words. There, `pitch` gives the result, and `text` gives the problem, the idea and the limit without repeating it. What a brief entry leaves out can go into `more`.

Write an entry at the length that its argument needs, and cut afterwards. To cut, take out a whole point, or make the entry a brief one. Never press the same points into fewer words, because the page then turns into a list of facts. On a day with 15 papers, fewer than eight get a full entry.

Each entry has layers. The reader sees the first and opens the others.

| Field        | Length                                         | What it holds                                                                             |
| ------------ | ---------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `short`      | 3 to 9 words                                   | a plain heading. The page puts the paper's own title under it                             |
| `pitch`      | 1 sentence, up to 40 words                     | what the paper found, with its main limit when that limit changes the decision to read it |
| `text`       | full: 130 to 260 words. Brief: 50 to 100       | the problem as the reader would meet it, the idea, the main result, the limit             |
| `for_reader` | 1 to 3 sentences, up to 60 words               | usually empty: what this paper changes for one named piece of the reader's work           |
| `more`       | 90 to 180 words, or up to 250 in a brief entry | how it works, for someone who opens it                                                    |
| notes        | 400 to 700 words                               | what was written down while reading the paper                                             |

The day's first paper has its figure in view, and its `text` can take up to 400 words when the argument needs them. Every other theme gets one figure in view. Further figures go in `more`.

### For the reader's work

`for_reader` starts empty, and on most days it stays empty in every entry. Write one only when you have a link that the reader could not have guessed from the paper's title. Then screen it. It has to pass all four questions:

1. **Does it name one piece of the reader's own work?** That is a paper, a package or a project that the profile or the reader's records name, or a paper that they starred. A topic or an interest is none.
2. **Does it say what is different for that piece now?** An assumption fails, a number changes, a step is no longer needed, or a claim has a rival.
3. **Would it be wrong for another researcher with the same interests?** When it would suit anyone in the field, it says nothing about this reader.
4. **Is it free of homework?** It gives no experiment to run, no check to make and nothing to try or to read. Readers plan their own research.

Leave the field empty when one answer is no. Don't repair a line that fails, because its problem is that there was no link.

This one fails all four: "Train a small prior-fitted network on a simulated prior at a fixed number of rows, and vary how many rows each table has. Under the theory's conditions, the smallest sufficient table size can first rise and then fall as the budget grows." It assigns a project that nobody asked for, repeats the paper's own result as if it were advice, and names nothing that the reader has made.

This one passes, for a reader whose profile names the code: "Your isochrone code assumes the extinction curve that this survey rules out toward the inner disk, so its distances there come out too large."

## An entry that works

This is the `text` of a full entry on a paper about models that learn from example rows:

> Models like TabPFN predict by looking at a set of labeled example rows, and they can only look at so many. If your table is too big, you have to choose which rows to show. It's tempting to choose different rows for every query, so that an unusual object gets compared with other unusual objects.
>
> This paper asks whether that's worth the trouble, and mostly it isn't. There seems to be a lot to gain: if you could try 16 sets of rows and keep whichever worked best for each query, the predictions would improve a lot. But you'd need the answers to do that, and part of the gain is luck, because one of 16 noisy guesses will usually land close.
>
> Without the answers, a trained selector recovers only 8 to 15% of that gap, and simply averaging the 16 predictions does about as well.
>
> [!opinion] So average first, and only add a selector if it beats that on your data. A cleverer selector could still exist, since this only tests the ones the author tried.

It opens with a situation that the reader has been in, and each sentence follows from the one before. It explains why the obvious idea looks good before it says why it fails. One result carries the entry, and the number of data sets, the models and the other scores are left to the notes. The limit is an ordinary sentence at the end. The last paragraph is the writer's advice and not the paper's, so it carries the mark of an opinion.

Read it again before you write the first entry, and write every entry as you would tell a colleague about the paper. Its subject and its phrases are not a form to fill in, so another paper can need another order.

## How to explain

- **Start with what goes wrong for someone doing the work,** in a case that the reader can picture. The idea comes next, then the result. Equations wait for the notes unless the argument is the equation.
- **Choose the one result that matters,** and give it with its number. Two or three numbers are enough for the open text of most papers. The others belong in `more`, in a figure or in the notes.
- **Join the sentences.** Say what causes what with "because", "so", "although" and "which". A row of short statements of equal length is hard to follow even when each one is clear.
- **Use the field's exact terms,** and explain a term in parentheses the first time when the profile suggests that the reader may not know it. Leave alone the terms that the reader works with every day.
- **Keep a limit close to the result it limits,** in the same paragraph or the next. A limit that appears only in the notes misleads everyone who doesn't open them.
- **Name what a number belongs to:** the model, the data set, the layer, the stage of training. Two numbers for the same thing need one sentence on why they differ.
- **Say how sure the evidence is.** A correlation stays a correlation, an experiment on one model stays on one model, and a bound is a bound.
- **Mark what is yours.** When you calculate or test something yourself, say so once, where it appears.
- **Papers that share a method or disagree should say so.** Link one to the other with `[words](2612.00002)`.

### Side notes and opinions

Two kinds of paragraphs get a mark at their start, and the page then sets them apart. Each mark goes on one paragraph of `text` or `more`.

- **`[!opinion]`** opens a paragraph with your own judgment: which result you would trust, what a comparison leaves out, whether the credit is deserved, what you would do. Say what it rests on, so that the reader can disagree. "Don't read much into the supervised model in that figure. It does worse than every single survey, so it's an easy opponent" is one. Most full entries have one such paragraph and none has more than two, because a reader wants to know what the paper says first.
- **`[!note]`** opens a side note: something useful that the argument doesn't need, such as a link to an earlier paper. One to three sentences. Put it before the paragraph that it belongs to, because a wide page shows it in the margin beside that paragraph.

What the authors found or concede is no opinion, and it stays unmarked. Don't mix the two in one paragraph: give the paper's result first, and start a new paragraph for what you make of it. A calculation of your own is a fact that you state as yours, and what you conclude from it is an opinion.

## Earlier papers

The reader's memory holds what earlier briefings explained. Before writing, read the notes on the earlier papers closest to each paper in the themes. Mention an earlier paper when the new one changes what the reader learned from it: it removes an assumption, contradicts a result, explains a mechanism, or supplies what a method was missing.

- Say what changes, in one or two sentences inside `text`, or inside `more` in a brief entry, and give the date. Mark it as a side note with `[!note]` when the entry reads well without it: "On December 3 you read a distance estimator that assumes a known extinction law. This survey measures the law along the same sight lines."
- Check both sides in the papers' own text. From notes marked as unchecked, say what the paper is about, and take no number or result unless you have opened the paper again.
- Say when the link is your own inference and neither paper makes it.
- A shared topic is no reason for a mention. Most papers will have no link, and a page without any is normal.
- Put the strongest link of the day in the opening.

## Style

- Write as people talk to a colleague. "You", contractions and short words are welcome.
- Say things literally. A metaphor, a slogan or a rhetorical question usually hides a statement that the reader would rather have.
- Leave out praise and excitement. "Rigorous", "exciting" and "perfect for you" carry no information.
- Don't describe the page or the process ("this section looks at", "three papers below"). Headings do that.
- Don't announce a point before making it. A colon comes before a list, an equation or a quotation.
- State what is true. Reserve "it is this and not that" for a mistake that the reader is likely to make.
- Write full sentences everywhere, captions and short lists included.

## The file

Write `RUN/briefing.json`. The build step adds titles, authors, grades, notes and counts from the run's other files.

```json
{
  "headline": "",
  "lede": "Paragraphs separated by a blank line. Link the paper to read: [its title](2612.00001)",
  "gaps": [],
  "themes": [
    {
      "title": "",
      "intro": "",
      "papers": [
        {
          "id": "2612.00001",
          "short": "",
          "pitch": "",
          "text": "",
          "more": "",
          "for_reader": "",
          "earlier": [],
          "because": null,
          "figure": null
        }
      ]
    }
  ],
  "also": [{ "id": "", "line": "" }],
  "missed": [{ "id": "", "reason": "" }],
  "visuals": [{ "id": "v-lead", "title": "", "note": "" }],
  "edit": null,
  "question": null
}
```

- **Text fields** take paragraphs, `- ` lists, `**bold**`, `*italic*`, links, small tables, `$math$` and `$$display math$$`. In JSON, write a backslash twice.
- **Figures** go where a paragraph holds only `[[v-lead]]`, with an empty line before and after it. See `page/visuals.md`.
- `because`: set it when an earlier reaction brought the paper in, such as "You starred two papers on stream gaps last week." The reaction has to be in the memory folder.
- `earlier`: the numbers of the earlier papers that the text uses. `build` checks the text's numbers against the memory's notes on them too. A link with the number of a paper that is not on the page opens it on arXiv.
- `edit`: `{ "file": "learned.md", "find": "exact text to replace, or empty to add", "replace": "new text", "why": "", "papers": ["id"] }`. `file` is `profile.md` or `learned.md`, and is always needed. `find` has to stand in that file once. See "Learning from reactions" in `rules/memory.md`. For a new bullet in `learned.md`, leave `find` empty and set `"section": "Selection"`, exactly as the heading is written.
- `updated`: today's date, when you change a page that the reader has already seen. The page shows it.
- `question`: `{ "text": "", "options": ["", ""] }`. Ask when the answer would change what is chosen next time and the profile doesn't already say. Set `edit` and `question` to null once the reader has answered.
