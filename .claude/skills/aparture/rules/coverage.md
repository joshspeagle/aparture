# Coverage

A run covers every arXiv announcement since the last run's `coveredThrough` date. arXiv announces papers in batches, on Sunday to Thursday evenings in US Eastern Time, and each batch carries the next day's date.

## With the script

`fetch` reads arXiv's bulk records, the interface that arXiv provides for this purpose. It keeps new papers and leaves out revisions. arXiv's records do not separate a late cross-list from a correction, so papers of the last 30 days with one version are kept and marked `late`, and the rest are listed in `RUN/left-out.json`. A paper that arXiv added to a covered date after the last run is also marked `late`. `fetch` counts these papers in a line of their own, and the page states the number. It writes:

- `RUN/papers/01.json`: every new paper, with its abstract
- `RUN/groups/01.md` and so on: about 40 abstracts each, in random order

arXiv adds the records of an announcement over some hours of the evening, in steps. Before 06:00 UTC, `fetch` leaves the announcement of that date for the next run, and says so. Pass that on to the reader.

When it finds no new papers, as at weekends and on holidays, say so in one line and stop.

It waits between requests, because arXiv asks for one request every three seconds. If it reports more than three announcements, ask the reader whether to cover all of them or the newest one. For the newest, run it again with `--latest`.

## With a browser

Use this when the script reports that it cannot reach arXiv.

1. For each category and each announcement date since the last `coveredThrough`, or for the newest date on a first run, open `https://arxiv.org/catchup/CATEGORY/YYYY-MM-DD?abs=True`. The page shows full abstracts. It has no entries on days without an announcement. Before 06:00 UTC, leave out the page of the current UTC date, because the announcement can be incomplete.
2. Check that the heading shows the date you asked for. Read "New submissions" and "Cross submissions" to the end, in several parts if the page is long. Stop at the heading "Replacement submissions".
3. Compare the number of papers you read with the number that each section heading states. They have to agree. arXiv can also serve a stored copy of the page that is hours old, and its numbers agree too. When a category that has papers on most days shows none or far fewer on the newest date, and arXiv has no holiday, treat it as a page that you could not read.
4. Grade the papers by `rules/grading.md`: provisional grades while you read, then one pass over the whole page to settle them.
5. Write one file per page, `RUN/papers/01.json` and so on, and its grades in `RUN/grades/` under the same name. Leave out the papers that `python3 scripts/memory.py seen MEMORY` lists, because an earlier run screened them. Write a file with an empty `papers` list for a page without entries, and no file for a page that you could not read. Helpers can take one page each, one after the other. The script joins the files, and a paper that two pages list keeps its higher grade.

```json
{
  "source": "browser",
  "from": "2026-12-24",
  "through": "2026-12-24",
  "categories": ["astro-ph.GA"],
  "papers": [
    {
      "id": "2612.00001",
      "title": "Exact title",
      "authors": ["A. Author", "B. Author"],
      "author_count": 2,
      "categories": ["astro-ph.GA"],
      "abstract": ""
    }
  ]
}
```

Give the first two or three authors and the total in `author_count`. When one of the names in `authorNames` of `config.json` is among all the authors, add `"own": true`. Copy the abstract for the papers with a Fit of 5 or higher, and leave it empty for the others. Write mathematics with symbols, such as `K ≥ 2` and `T_eff`. Wait 15 seconds between pages, as arXiv's site asks.

## With a web reader alone

A web reader can return a stored copy that is days old. Use it on the same catch-up pages, and only when the heading shows the right date and the counts agree. If they do not, tell the reader that today's papers could not be fetched.

## What to say

State the announcements covered and the number of papers. If anything was missed, put it on the page in `gaps`, such as "stat.ME could not be reached". A category without new papers is covered. When a category could not be read on one of the dates, `save` records an earlier `coveredThrough`, so the next run asks for the same dates again. The script stops when a category fails, and then there is no run to save.

## Crediting arXiv

arXiv asks products that use its API to show this statement: "Thank you to arXiv for use of its open access interoperability. This product was not reviewed or approved by, nor does it necessarily express or reflect the policies or opinions of, arXiv." The page template has it in the footer. If you deliver a briefing in another form, put it at the end.
