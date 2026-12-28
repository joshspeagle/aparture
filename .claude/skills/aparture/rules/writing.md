# Writing the briefing

The web app gives its models the sections from "The page" to "Style" word for word. Commands and file names belong in "Two checks before the page goes out" and "The file".

The reader opens the page to find out what changed in their field today and which papers deserve their time. Someone who follows the subject loosely should be able to say, after two minutes with a paper's entry, what problem it takes on, what the authors did, what they found and where it stops working.

## The page, from top to bottom

1. **Headline.** The day's most useful finding, in words the reader would use with a colleague.
2. **Opening,** 120 to 200 words. The first paragraph gives that finding with its number, its cause and the case where it holds least. The second gives the strongest result of the other themes. The last names the one paper to read and says why. When nothing connects the day's papers, say so.
3. **Two to five themes,** the most important first. The title makes a claim that all its papers support. The introduction takes 40 to 80 words. It explains the problem that the papers share, and says what they show together that none shows alone. When they show nothing together, say what still separates them.
4. **Papers inside the themes,** in reading order. Every paper here was read in full or in large part.
5. **Also worth knowing.** Five to ten papers known from their abstracts, one or two full sentences each. Start with the ones nearest the reader's own field.
6. **Nearly made it.** The next papers in the ranking, each with the reason it stopped there.
7. **Everything screened.** The page lists it from the grades.

A usual day has about 10 papers in the themes, and a full one has 20. The visible part should take 10 to 15 minutes. A quiet day gets a short page.

## One paper

Each entry has layers. The reader sees the first and opens the others.

| Field        | Length                                | What it holds                                                                             |
| ------------ | ------------------------------------- | ----------------------------------------------------------------------------------------- |
| `short`      | 3 to 9 words                          | a plain heading. The page puts the paper's own title under it                             |
| `pitch`      | 1 sentence                            | what the paper found, with its main limit when that limit changes the decision to read it |
| `text`       | 100 to 200 words, in short paragraphs | the problem with a concrete case, the idea, the result with its number, the limit         |
| `for_reader` | 1 to 3 sentences                      | something specific that the reader could do, check or connect                             |
| `more`       | 90 to 180 words                       | how it works, for someone who opens it                                                    |
| notes        | 400 to 700 words                      | what was written down while reading the paper                                             |

The day's first paper gets 300 to 400 words of `text`, with its figure in view, and no `more`. Every other theme gets one figure in view. Further figures go in `more`.

`for_reader` needs a real connection. "Your isochrone fits use the same extinction curve, so this correction applies to them" is one. "This directly matches your interest in inference" tells the reader nothing, so leave the field empty in such a case.

## How to explain

- **Start with what goes wrong for someone doing the work,** with a case and a number. The idea comes next, then the result. Equations wait for the notes unless the argument is the equation.
- **Join the sentences.** Say what causes what with "because", "so", "although" and "which". A row of short statements of equal length is hard to follow even when each one is clear.
- **Use the field's exact terms,** and explain a term in parentheses the first time when the profile suggests that the reader may not know it. Leave alone the terms that the reader works with every day.
- **Put a limit in the sentence that states the result it limits.** A limit that appears only in the notes misleads everyone who doesn't open them.
- **Name what a number belongs to:** the model, the data set, the layer, the stage of training. Two numbers for the same thing need one sentence on why they differ.
- **Say how sure the evidence is.** A correlation stays a correlation, an experiment on one model stays on one model, and a bound is a bound.
- **Mark what is yours.** When you calculate or test something yourself, say so once, where it appears.
- **Papers that share a method or disagree should say so.** Link one to the other with `[words](2612.00002)`.

## Earlier papers

The reader's memory holds what earlier briefings explained. Before writing, read the notes on the earlier papers closest to each paper in the themes. Mention an earlier paper when the new one changes what the reader learned from it: it removes an assumption, contradicts a result, explains a mechanism, or supplies what a method was missing.

- Say what changes, in one or two sentences inside `text`, and give the date: "On December 3 you read a distance estimator that assumes a known extinction law. This survey measures the law along the same sight lines."
- Check both sides in the papers' own text. From notes marked as unchecked, say what the paper is about, and take no number or result unless you have opened the paper again.
- Say when the link is your own inference and neither paper makes it.
- A shared topic is no reason for a mention. Most papers will have no link, and a page without any is normal.
- Put the strongest link of the day in the opening.

## Style

- Say things literally. A metaphor, a slogan or a rhetorical question usually hides a statement that the reader would rather have.
- Leave out praise and excitement. "Rigorous", "exciting" and "perfect for you" carry no information.
- Don't describe the page or the process ("this section looks at", "three papers below"). Headings do that.
- Don't announce a point before making it. A colon comes before a list, an equation or a quotation.
- State what is true. Reserve "it is this and not that" for a mistake that the reader is likely to make.
- Write full sentences everywhere, captions and short lists included.

## Two checks before the page goes out

Give each to a helper that has not seen the work. Without helpers, do them yourself after a break in the conversation, reading the finished page from the top.

1. **A cold read.** The helper gets the page and nothing else. For each paper it writes one sentence on the problem, the idea, the result and the limit, and quotes any sentence that lost it. Rewrite every entry that it could not explain.
2. **A fact check.** The helper compares every sentence with the notes. It looks for a dropped qualifier, a number attached to the wrong thing, a claim stronger than its source, and a contradiction between layers.

`build` looks for each number and each quote in its sources. It cannot tell whether an explanation is right or clear.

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
- **The last paragraph of `lede`** stands in a box of its own when it links to a paper of the page, with a button that leads there. Keep it to the paper and the reason.
- **Figures** go where a paragraph holds only `[[v-lead]]`, with an empty line before and after it. See `page/visuals.md`.
- `because`: set it when an earlier reaction brought the paper in, such as "You starred two papers on stream gaps last week." The reaction has to be in the memory folder.
- `earlier`: the numbers of the earlier papers that the text uses. `build` checks the text's numbers against the memory's notes on them too. A link with the number of a paper that is not on the page opens it on arXiv.
- `edit`: `{ "file": "learned.md", "find": "exact text to replace, or empty to add", "replace": "new text", "why": "", "papers": ["id"] }`. `file` is `profile.md` or `learned.md`, and is always needed. `find` has to stand in that file once. See "Learning from reactions" in `rules/memory.md`. For a new bullet in `learned.md`, leave `find` empty and set `"section": "Selection"`, exactly as the heading is written.
- `updated`: today's date, when you change a page that the reader has already seen. The page shows it.
- `question`: `{ "text": "", "options": ["", ""] }`. Ask when the answer would change what is chosen next time and the profile doesn't already say. Set `edit` and `question` to null once the reader has answered.
