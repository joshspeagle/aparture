# Which papers a run covers

A run covers every arXiv announcement since the last run in your memory folder, for the categories that you chose. A skipped day or a holiday loses nothing. The reach is limited to 30 days.

<Fig name="calendar" alt="Two weeks with three rows. Bars in the first row show when papers were submitted, and dots in the second row the evenings on which arXiv announced them, Sunday to Thursday. The third row shows four runs, on a Wednesday, Thursday, Monday and Thursday. They cover 2, 1, 2 and 3 announcements.">

arXiv announces papers on Sunday to Thursday evenings, US Eastern Time. Each announcement holds the papers that were submitted between two 14:00 deadlines, and the one on Monday evening holds a whole weekend. The numbers below the runs count the announcements that each one covers.

</Fig>

- **On a first run,** the newest announcement is covered.
- **With <span class="ui-action">Cover the newest announcement alone</span>,** or `--latest` on the command line, the announcements in between are left out for good, and the page says which.

A briefing shows the dates of its announcements in UTC, one day after the evening on which arXiv sends them. Aparture selects whole announcements, because one of them spans at least two submission dates.

## Categories {#categories}

Every new paper of your categories is graded, so more categories mean a higher cost and more papers to choose from. Two or three are a good start. The menu in <span class="ui-action">Settings</span> lists them all, and arXiv [describes each one](https://arxiv.org/category_taxonomy).

- **Cross-lists count.** A paper that its authors listed in a second category appears under both, and Aparture grades it once.
- **Choose single categories,** such as `stat.ME`. A whole archive such as `stat` is not accepted. <span class="ui-action">Add all</span> in the menu adds every category of an archive.
- **Some archives have no parts.** `gr-qc`, `quant-ph`, `hep-th`, and the other archives of high-energy and nuclear physics are single categories.

- **A category that you add later** starts with the last announcement that a run covered. Aparture does not go back for its older papers.

If good papers are missing, look at which categories your own recent papers are listed in, and add those.

## New papers and revisions {#revisions}

Aparture keeps papers that arXiv announces for the first time, and leaves out revisions of older ones. It also leaves out papers that a run of the last 90 days screened.

A paper that arXiv's moderators held for up to 30 days counts as new on the day of its announcement. arXiv's records do not say which papers are new, so Aparture infers it from the dates. The result is wrong in these rare cases:

- A paper that no earlier run has seen appears as new when its authors revise it within a week of its submission.
- Such a paper also appears as new when arXiv corrects its record within 30 days.
- A held paper is missed when its authors revise it before your next run.

## Where the lists come from {#sources}

Aparture asks arXiv's interface for bulk use, OAI-PMH. One request there covers a whole archive for a range of dates.

When that fails after several tries, the app uses arXiv's search interface, Atom, for the rest of the run. Atom gives only submission times, so Aparture estimates the announcement dates, and a paper that was held for several days can be missed. If one hour in a category holds more papers than Atom sends, the page says so, and the next run asks for these dates again.

## Requests to arXiv {#requests}

- **Lists of papers:** Requests are 3 to 5 seconds apart. arXiv's terms allow one every three seconds.
- **Pages and PDFs:** Requests are 15 seconds apart, as arXiv's `robots.txt` asks.
- **Errors:** A list request is tried again up to three times after a rate limit or a server error, and once after no answer. A request for a paper is tried again up to three times.
- **Contact address:** Aparture can send an address with every request, so that arXiv can reach you. Set [`ARXIV_CONTACT_EMAIL`](/details/environment#arxiv-contact-email) for this.

## Next

- [How a run works](/details/run)
- [Settings and models](/details/settings)
