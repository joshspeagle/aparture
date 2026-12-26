# arXiv ingestion

At the start of a run, Aparture gets the new papers of your categories from arXiv. A run has no settings for this apart from the categories and the option to cover the newest announcement alone.

## Two sources {#two-paths}

- **OAI-PMH** is the interface that arXiv provides for bulk use. One request covers a whole archive, such as `cs` or `stat`, for a range of dates. All physics archives, `astro-ph` included, are one set. Selecting ten `cs` categories takes the same requests as selecting one.
- **Atom** (`export.arxiv.org/api/query`) is arXiv's search interface. It takes one request for each category and has stricter rate limits.

Aparture asks OAI-PMH first. When that fails after several tries, the rest of the run uses Atom, and the log says `OAI failed` and `falling back to Atom`.

## Which announcements a run covers {#coverage}

arXiv announces new papers in batches on Sunday to Thursday evenings, US Eastern Time. A batch holds the papers submitted between 14:00 on one weekday and 14:00 on the next, so it spans two or more submission dates. Aparture selects whole batches by announcement date, because selecting one submission date would drop part of a batch.

- **Usually:** A run covers every announcement since the last run in the memory folder. A skipped day or a holiday loses nothing. The reach is limited to 30 days.
- **On a first run:** A run covers the newest announcement.
- **With <span class="ui-action">Cover the newest announcement alone</span>, or `--latest`:** The announcements in between are left out for good, and the page says which.

A briefing shows the announcement dates of its papers. These are UTC dates, one day after the evening on which arXiv sends the announcement.

The covered date moves forward when a run is saved in the memory folder. A run that stopped leaves it alone. Each run asks for the last covered date again, because arXiv can still be publishing that day's records, and leaves out the papers that it has seen.

## Papers that were seen before {#seen}

A paper that a run of the last 90 days screened is left out. This includes the runs of the [agent skill](/add-ons/agent-skill) in the same memory folder. A paper that is listed in several of your categories counts once.

## Revised papers {#window-semantics}

Aparture keeps papers that arXiv announces for the first time and drops revisions of older ones. A paper that arXiv's moderators held for up to 30 days still counts as new on the day it is announced.

OAI-PMH does not mark new papers as such, so three rare cases differ. If no earlier run has seen a paper, it counts as new when it is revised within a week of its submission, or when arXiv corrects its record within 30 days. A held paper is missed if its authors revise it before your next run.

## Limits of the Atom source

Atom reports submission times alone. Aparture then estimates each paper's announcement date from arXiv's published schedule, so a paper that moderators held for several days can be missed.

Aparture asks Atom for at most 300 papers at a time and splits a longer list into shorter time ranges, down to one hour. If one hour in a category still reaches the limit, the page says that arXiv sent only part of its list for this category, and the next run asks for these dates again.

## Requests to arXiv

- **Lists of papers:** Requests are 3 to 5 seconds apart.
- **Pages and PDFs of papers:** Requests are 15 seconds apart, as arXiv's `robots.txt` asks.
- **Errors:** A rate limit or a server error is retried up to three times for a list, and a list request without an answer once. A request for a paper is retried up to three times.
- **Your address:** Requests carry a contact address when you set [`ARXIV_CONTACT_EMAIL`](/reference/environment#arxiv-contact-email).

[Troubleshooting](/reference/troubleshooting#arxiv-rate-limits) explains the messages.
