# Reading a paper in full

The web app gives its models "Reading" and "Notes" word for word. Commands and file names belong in "With the scripts".

## With the scripts

Get the text with `python3 scripts/aparture.py text --run RUN ID ID ID`. It saves arXiv's HTML version as `RUN/text/ID.txt`, with a list of figures in `RUN/text/ID.json`. When a paper has no HTML version it saves the PDF. Read it with your own PDF tool, and save its text as `RUN/text/ID.txt` if the script could not. The script waits 15 seconds between papers, as arXiv's site asks, so fetch every paper with one command before helpers start to read.

When a result stands in a figure alone, open the image. Its address is `https://arxiv.org/html/` with the figure's `src` from `RUN/text/ID.json`, and with `ID/` before the `src` when that does not begin with the paper's number. The `src` is the first panel of a figure, and the page `https://arxiv.org/html/ID` has the others. Look at a picture, and read a drawing in SVG as text too. In the notes, name the figure and call a value that you read off it approximate. If you cannot open it, say there that the result stands in that figure alone.

Open the figures that you need and no others, 15 seconds apart. Helpers read at the same time and cannot keep that pause between them. So a helper names the figure and the values that it needs in its answer, and the agent that started the helpers opens the image and adds the values to the notes.

When another agent writes the briefing, end the notes with a section `### For the writer`. It holds what helps the writer alone, such as the values for a drawing, a doubt, the everyday case that shows the problem best, or a piece of the reader's own work that the paper changes. Most papers have none of the last. The page and the memory leave this section out, and `check` accepts no number from it, so a number that the briefing uses stands above it.

Without internet access for scripts, open `https://arxiv.org/html/ID` in the browser and read the page to the end of the conclusions.

Write one file for each paper, `RUN/notes/ID.md`. The briefing is written from it, and the page shows it to a reader who opens "Full notes". It opens with these lines, and the notes follow:

```markdown
---
read: full
source: script
version: v2
minutes: 30
---
```

- **`read`:** `full`, `part` or `abstract`. With `part`, the notes say what was not read, and the page says so beside the authors.
- **`source`:** `script` when the text was saved to a file, `browser` when you read it on a page. Code cannot check a quote from a browser, so find it on the page again after you write it down.
- **`minutes`:** how long a careful reading of the main text would take.
- **`html: no`:** add this line when a paper that you read in a browser has no HTML version, so that the page leaves out the link.
- **`model: NAME`:** add this line when another model read this paper than the one that you give to `save`. The memory then names that model beside the notes.

`build` looks for the quotes in the saved text. It stops when a paper's entry has a number that is in neither its notes, its text nor its abstract. The headline, the opening, the themes and the captions may use all notes and the abstracts of the papers on the page.

Never describe a paper as read when you saw its abstract alone.

## Reading

Abstracts often overstate how general a result is. Read the introduction for the claim, the methods for what was done, the results for the evidence, and the discussion for what the authors concede. Then ask what the authors left out: the comparison that is missing, the case where the method fails, the assumption that the experiments don't meet. When a result can be checked with a short calculation, do it.

Leave out a claim when you cannot find the passage that supports it.

## Notes

```markdown
### Setup

One sentence on what the method measures or decides, then the notation, then the main equation:

$$z = \mathbf{w}\cdot\mathbf{x}$$

A sentence that says what every symbol is, and one that says what the equation does.

### Results

- Each result with its number, and with the data and the setting it belongs to.

### Limits

What the authors concede, then what you noticed. Mark your own calculations with "I".

The sentence of the paper that carries the claim or its limit:

> Copied exactly, at least 40 characters long.
```

- **Length:** 400 to 700 words. Headings can change to fit the paper.
- **Symbols:** write mathematics in TeX between dollar signs.
- **Quotes:** at least one, copied with its punctuation, from the main text where possible. A quote with little mathematics is easier to match.
- **Numbers:** write down every number that the briefing could use, with its unit and its place in the paper. The briefing's numbers are checked against these notes and the paper. A rounded number passes, such as "about 8,000" for 8,192 or "1.2 million" for 1,234,567. A result of your own calculation has to be in the notes.
- **Figure:** note which figure of the paper shows something that a sentence cannot, or the table rows or formula that a new drawing would need.
