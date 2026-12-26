# arXiv ingestion

Aparture harvests metadata from arXiv through a two-tier architecture that pairs arXiv's bulk OAI-PMH endpoint with an automatic fallback to the legacy Atom query API. In standard operation, Auto mode selects the optimal path automatically, while understanding how date windows, subcategory fill-ups, and caching work helps when tuning category coverage or diagnosing network errors.

## OAI-PMH and Atom harvesting paths {#two-paths}

- **OAI-PMH (`arXivRaw`)**: Serves as arXiv's officially recommended bulk-harvest protocol. A single OAI-PMH request accepts a date range and a top-level archive set (such as `cs`, `stat`, or `physics`) and returns all records in that archive updated within the window, covering every selected subcategory under that prefix in one query.
- **Atom (`export.arxiv.org/api/query`)**: Serves as the legacy search endpoint. Because the Atom API queries one subcategory at a time and shares arXiv's rate-limit bucket for interactive search queries, harvesting eight `cs.*` subcategories requires eight separate serial requests under Atom compared to a single bulk harvest under OAI-PMH.

<div style="margin: 1.5rem 0; padding: 1.25rem; border: 1px solid var(--vp-c-divider); border-radius: 12px; background: var(--vp-c-bg-soft);">
  <svg viewBox="0 0 720 430" style="width: 100%; height: auto; max-width: 720px; display: block; margin: 0 auto;" role="img" aria-label="arXiv ingestion architecture showing the localStorage TTL cache, OAI-PMH arXivRaw harvest since the last briefing, subcategory fill-up hydration slices, and circuit-breaker fallback to the Atom API">
    <defs>
      <marker id="ai-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 8 5 L 0 9 z" fill="var(--vp-c-text-3)" />
      </marker>
      <marker id="ai-arrow-brand" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 8 5 L 0 9 z" fill="var(--vp-c-brand-1)" />
      </marker>
    </defs>
    <rect x="40" y="14" width="640" height="52" rx="8" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)" stroke-width="1.4" />
    <text x="60" y="37" font-family="var(--vp-font-family-mono)" font-size="13" font-weight="700" fill="var(--vp-c-text-1)">1. Local Cache Lookup (aparture-arxiv-cache)</text>
    <text x="60" y="55" font-family="var(--vp-font-family-base)" font-size="12" fill="var(--vp-c-text-2)">Keyed by archive set/category, date range, mode, and paper versions (default 60 min TTL)</text>
    <line x1="230" y1="66" x2="230" y2="92" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ai-arrow)" />
    <text x="242" y="83" font-family="var(--vp-font-family-mono)" font-size="11" fill="var(--vp-c-text-2)">cache miss</text>
    <rect x="40" y="94" width="380" height="82" rx="8" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)" stroke-width="1.4" />
    <text x="58" y="118" font-family="var(--vp-font-family-mono)" font-size="12" font-weight="700" fill="var(--vp-c-text-1)">2a. Primary: OAI-PMH Bulk Harvest (arXivRaw)</text>
    <text x="58" y="138" font-family="var(--vp-font-family-base)" font-size="11.5" fill="var(--vp-c-text-2)">One request per top-level set (cs, stat, physics, astro-ph)</text>
    <text x="58" y="156" font-family="var(--vp-font-family-base)" font-size="11" fill="var(--vp-c-text-2)">Starts at the last covered announcement and leaves the end open</text>
    <path d="M 420 135 L 458 135" fill="none" stroke="var(--vp-c-brand-1)" stroke-width="1.6" stroke-dasharray="4,3" marker-end="url(#ai-arrow-brand)" />
    <rect x="460" y="94" width="220" height="82" rx="8" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1.6" />
    <text x="472" y="118" font-family="var(--vp-font-family-mono)" font-size="11" font-weight="700" fill="var(--vp-c-brand-1)">2b. Circuit-Breaker Fallback</text>
    <text x="472" y="138" font-family="var(--vp-font-family-base)" font-size="11" fill="var(--vp-c-text-1)">On hard OAI error, switches prefix</text>
    <text x="472" y="154" font-family="var(--vp-font-family-base)" font-size="11" fill="var(--vp-c-text-1)">and remaining sets to Atom API</text>
    <text x="472" y="169" font-family="var(--vp-font-family-mono)" font-size="10.5" fill="var(--vp-c-text-2)">(export.arxiv.org/api/query)</text>
    <line x1="230" y1="176" x2="230" y2="206" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ai-arrow)" />
    <path d="M 570 176 L 570 192 L 360 192 L 360 206" fill="none" stroke="var(--vp-c-brand-1)" stroke-width="1.5" marker-end="url(#ai-arrow-brand)" />
    <rect x="40" y="208" width="640" height="92" rx="8" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)" stroke-width="1.4" />
    <text x="60" y="232" font-family="var(--vp-font-family-mono)" font-size="11.5" font-weight="700" fill="var(--vp-c-text-1)">3. Subcategory Fill-Up Hydration (when count &lt; minPapersPerSubcategory, default 5)</text>
    <text x="60" y="252" font-family="var(--vp-font-family-base)" font-size="12" fill="var(--vp-c-text-2)">Fetches incremental non-overlapping outer slices back from the main window until threshold is met:</text>
    <rect x="60" y="262" width="175" height="26" rx="5" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-width="1" />
    <text x="147" y="279" font-family="var(--vp-font-family-mono)" font-size="11.5" fill="var(--vp-c-text-1)" text-anchor="middle">Slice 1: days -3 to -1</text>
    <rect x="255" y="262" width="175" height="26" rx="5" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-width="1" />
    <text x="342" y="279" font-family="var(--vp-font-family-mono)" font-size="11.5" fill="var(--vp-c-text-1)" text-anchor="middle">Slice 2: days -7 to -4</text>
    <rect x="450" y="262" width="190" height="26" rx="5" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-width="1" />
    <text x="545" y="279" font-family="var(--vp-font-family-mono)" font-size="11.5" fill="var(--vp-c-text-1)" text-anchor="middle">Slice 3: days -14 to -8</text>
    <line x1="360" y1="300" x2="360" y2="328" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ai-arrow)" />
    <rect x="40" y="330" width="640" height="82" rx="8" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1.5" />
    <text x="60" y="354" font-family="var(--vp-font-family-mono)" font-size="13" font-weight="700" fill="var(--vp-c-text-1)">4. Cross-Category Deduplication &amp; 90-Day Seen-Papers Filter</text>
    <text x="60" y="374" font-family="var(--vp-font-family-base)" font-size="12" fill="var(--vp-c-text-2)">Merges cross-listings and applies the 90-day seen-papers index</text>
    <text x="60" y="394" font-family="var(--vp-font-family-mono)" font-size="11.5" font-weight="600" fill="var(--vp-c-brand-1)">Status reported as: arXiv: auto-oai | auto-mixed | auto-atom</text>
  </svg>
</div>

## Ingestion mode

Under **Settings → Advanced → Ingestion mode**, you can select how Aparture routes arXiv metadata requests:

- **Auto (recommended)**: Serves as the default mode. Aparture queries OAI-PMH first for each top-level archive prefix. If any prefix encounters an unrecoverable OAI-PMH failure (rate limiting, network failure, or XML parse error after retries), a per-run circuit breaker trips so that the failed prefix, any remaining prefixes, and any fill-ups in that run fall back automatically to the Atom API. A rate limit or a server error is retried up to three times first, and a request that arXiv does not answer is retried once. The circuit breaker resets at the start of the next run.
- **OAI-PMH only**: Forces all harvesting through the OAI-PMH endpoint and halts the run if OAI-PMH is unreachable, which is useful when testing OAI-PMH connectivity or avoiding `/api/query` traffic entirely.
- **Atom only**: Forces all requests through the legacy `/api/query` endpoint, serving as a manual override if OAI-PMH experiences an extended upstream outage.

## Paper versions {#window-semantics}

Because OAI-PMH filters records by their most recent metadata or version update date (`datestamp`), whereas the Atom API's `submittedDate:[…]` query filters by the initial `v1` submission date, a paper originally submitted in 2019 that posts a `v2` revision today appears in a raw OAI-PMH harvest.

The **Paper Versions** setting under Advanced Options (`arxivWindowSemantics`) controls how Aparture handles revised versions:

- **Submitted only (default)**: Keeps papers that arXiv is announcing for the first time and drops revisions of older papers, which the `arXivRaw` version history identifies. A paper that arXiv's moderators held for up to 30 days still counts as new on the day it is announced. OAI-PMH does not mark new papers as such, so three rare cases differ. If no earlier run has seen a paper, it counts as new when it is revised within a week of its submission, or when arXiv corrects its record within 30 days. A held paper is missed if its authors revise it before your next run.
- **Include updates**: Retains both newly submitted `v1` preprints and revised versions (`v2`, `v3`, and higher) of older papers updated within the window.

If you notice older preprints appearing in your briefing after changing settings, verify that **Paper Versions** is set to **Submitted only**.

## Which announcements a run covers {#coverage}

arXiv announces new papers in batches on Sunday to Thursday evenings. Each batch holds the papers submitted between 14:00 Eastern Time on one weekday and 14:00 on the next, so it spans two or more submission dates. Aparture selects whole batches by announcement date, because selecting one submission date would drop part of each batch.

- **After your first briefing**: A run covers every announcement since the last saved briefing, so a skipped day or a holiday loses nothing. The reach is limited to 30 days.
- **On a first run**: A run covers the newest announcement. **Days to Look Back** (`daysBack`, default 1) raises the number of announcements, and it also sets a minimum for later runs.
- **After a long break**: When more than three announcement days have passed, **Start Analysis** asks whether to cover all of them or the newest one alone. The question appears before anything is fetched. Choosing the newest leaves the other announcements out for good.

The briefing header states the announcement dates of its papers. These are UTC dates, one day after the evening on which arXiv sends the announcement.

The covered date moves forward when a briefing is saved, or when a run finishes and finds nothing relevant. In the second case, the papers of the newest announcement stay unseen, so you can adjust your criteria and screen them once more. A day on which arXiv only edits earlier papers does not move the date. A stopped run leaves the date alone and loses nothing. When some papers could not be screened or scored, the date moves no further than the first of their announcements, so the next run requests them again. A paper that the model declines or answers with an unusable reply does not hold the date, and the run names it in an error. The next run requests the last covered date again, because a run can land while arXiv is still publishing that day's records. The [seen-papers index](../using/tuning-the-pipeline.md#duplicate-detection) removes the repeats.

The Atom API reports submission times alone. On that path, Aparture estimates each paper's announcement date from arXiv's published schedule, so a paper that moderators held for several days can be missed. Aparture requests at most 300 papers at a time from the Atom API and splits a longer list into shorter time ranges, down to one hour. If a single hour in one category still reaches the limit, the run shows an error that names the category, and `candidates.json` lists it under `truncated` in the headless runner. The next run starts at the last covered announcement, so papers that this limit cut from an older announcement are not requested again.

## Fill-ups

When a lower-volume subcategory returns fewer than `minPapersPerSubcategory` papers from the main window, Aparture issues targeted follow-up queries across progressively wider lookback slices for that subcategory alone:

- **Min papers per subcategory**: Sets the minimum paper count below which fill-up queries trigger (default 5; set to `0` to disable fill-ups).
- **Fill-up lookback (days)**: Defines cumulative extra lookback horizons (default `3, 7, 14`). If a subcategory has fewer than 5 papers after the initial fetch, Aparture fetches the outer slice covering days `-3` through `-1` before the main window; if the count still remains below 5, it fetches days `-7` through `-4`, and finally days `-14` through `-8`, stopping as soon as the threshold is reached. Leaving this field empty disables fill-ups. An entry that is not a comma-separated list of whole numbers from 1 to 365 is marked as an error, and the saved value stays in force.

A cross-listed paper counts toward every selected category that it lists. A failed fill-up query is retried at most once, because the older papers are optional. If arXiv still does not answer, the run keeps the papers from the main window and the status log names the categories that received no older papers.

Because each fill-up step requests only the non-overlapping outer date slice counted backward from the main window, Aparture never re-downloads records already retrieved in earlier slices.

## Cache

The papers in your selected categories are cached in browser `localStorage` under `aparture-arxiv-cache` so that repeating a run within the cache time-to-live (default TTL: 60 minutes; set to `0` to disable) skips network requests to arXiv altogether.

Cache entries are keyed by archive set and its selected subcategories, date range, and ingestion mode (`OAI-PMH` vs. `Atom`), and fill-up cache entries additionally key on paper versions (`Submitted only` vs. `Include updates`). A change to the category selection therefore fetches the affected archives again. Expired entries are removed on the next run. The cache holds at most 2.5 million characters, about 1,500 papers, and it is cleared when settings or a briefing need the space. To clear the harvest cache manually from the browser console, run:

```js
localStorage.removeItem('aparture-arxiv-cache');
```

## Troubleshooting

At the end of Stage 1, the run status line reports which harvesting path executed: `arXiv: auto-oai` (all sets succeeded via OAI-PMH), `auto-mixed` (initial sets succeeded via OAI-PMH before a later set tripped the fallback), or `auto-atom` (all sets used the Atom fallback). If a run reports `auto-atom` and Stage 1 takes noticeably longer than usual, inspect the browser console and terminal output for the underlying OAI-PMH error:

- **Rate-limited**: The `/api/query` Atom fallback enforces stricter rate limits than OAI-PMH; if Atom also rate-limits your IP, wait 30 to 60 minutes before starting a new run.
- **Network error**: Seeing `harvest-arxiv proxy unreachable` in the browser console indicates that the client could not reach the local `/api/harvest-arxiv` Next.js API route, whereas seeing `OAI proxy network error` in the `npm run dev` terminal indicates that the local server could not reach `oaipmh.arxiv.org`.
- **Parse error**: Indicates a truncated or malformed upstream XML response from arXiv; re-running the fetch after a brief pause typically resolves it.

You can switch **Ingestion mode** temporarily to **OAI-PMH only** to test OAI-PMH health directly or to **Atom only** during an upstream OAI-PMH maintenance window.
