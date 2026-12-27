// Inter-request spacing for arXiv HTTP traffic.
//
// arXiv's stated floor is 1 req / 3 s. Deterministic 3000 ms back-to-back
// trips their sliding-window abuse heuristics more often than jittered
// spacing, so we jitter 3000–5000 ms between consecutive requests.

export function arxivSpacingMs() {
  return 3000 + Math.floor(Math.random() * 2000);
}

// Pages and files on arxiv.org itself (the /html rendering, figure images,
// PDFs) are crawler traffic, not API calls: arxiv.org/robots.txt sets
// Crawl-delay: 15 for them. The 3 s floor above is for the API hosts
// (export.arxiv.org, oaipmh.arxiv.org).
const ARXIV_PAGE_DELAY_MS = 15_000;

export function arxivPageSpacingMs() {
  return ARXIV_PAGE_DELAY_MS + Math.floor(Math.random() * 2000);
}

export function arxivSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
