# Which papers a run covers

A run covers every arXiv announcement since the last run in your memory folder, for the [categories](/use/profile#categories) that you chose. If you skip a day, the next run covers its papers too, up to 30 days back.

<Fig name="calendar" alt="Two weeks with three rows. Bars in the first row show when papers were submitted, and dots in the second row the evenings on which arXiv announced them, Sunday to Thursday. The third row shows four runs, on a Wednesday, Thursday, Monday and Thursday. They cover 2, 1, 2 and 3 announcements.">

arXiv announces papers on Sunday to Thursday evenings, US Eastern Time. Each announcement holds the papers that were submitted between two 14:00 deadlines, and the one on Monday evening holds a whole weekend. The numbers below the runs count the announcements that each one covers.

</Fig>

- **On a first run,** the newest announcement is covered.
- **With <span class="ui-action">Cover the newest announcement alone</span>,** or `--latest` on the command line, the announcements in between are left out for good, and the page says which.

arXiv adds the papers of an announcement to its lists over some hours. It [names about 22:30 Eastern Time](https://info.arxiv.org/help/oa/index.html) for this, but papers can still come after that. A run that starts before 06:00 UTC leaves the announcement of that evening for the next run, and says so.

A briefing shows the dates of its announcements in UTC, one day after the evening on which arXiv sends them. One announcement holds papers from at least two submission dates, so Aparture selects papers by announcement. arXiv can add papers to an announcement that an earlier run covered, and a category that you add brings papers of that day too. The next run screens them, and the page says how many they are.

## New papers and revisions {#revisions}

Aparture keeps papers that arXiv announces for the first time, and leaves out revisions of older ones. It also leaves out papers that a run of the last 90 days screened.

A paper that arXiv's moderators held for up to 30 days counts as new on the day of its announcement. arXiv's records do not say which papers are new, so Aparture infers it from the dates. Aparture misjudges a paper in these cases:

- A paper that no earlier run has seen appears as new when its authors revise it and it was submitted less than a week before the first announcement that the run covers.
- Such a paper also appears as new when arXiv corrects its record within 30 days.
- A held paper is missed when its authors revise it before your next run.

## Where the lists come from {#sources}

Aparture asks arXiv's interface for bulk use, OAI-PMH, for the papers of a range of dates. When that fails after several tries, the app uses arXiv's search interface, Atom, for the rest of the run. Atom gives only submission times, so Aparture estimates the announcement dates, and a paper that was held for several days can be missed. If the list from Atom is incomplete, the page says so, and the next run asks for these dates again.

Requests run one after another, because arXiv's servers are shared. Lists are 3 to 5 seconds apart, within arXiv's terms of one every three seconds. Pages and PDFs are 15 seconds apart, as arXiv's `robots.txt` asks.
