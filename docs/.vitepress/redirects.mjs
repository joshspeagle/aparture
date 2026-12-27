// Pages at the documentation's old addresses, which links in other places and
// in older versions of the app still use. Each sends the reader to the new page.

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const REDIRECTS = {
  'getting-started/install': 'start/app',
  'getting-started/verify-setup': 'details/settings#check',
  'getting-started/api-keys': 'start/keys',
  'getting-started/api-keys-anthropic': 'start/keys#anthropic',
  'getting-started/api-keys-google': 'start/keys#google',
  'getting-started/api-keys-openai': 'start/keys#openai',
  'getting-started/api-keys-xai': 'start/keys#xai',
  'getting-started/api-keys-openrouter': 'start/keys#openrouter',
  'getting-started/local-models': 'start/own-server',
  'using/first-briefing': 'start/app',
  'using/reading-a-briefing': 'use/briefing',
  'using/giving-feedback': 'use/briefing#react',
  'using/writing-a-profile': 'use/profile',
  'using/tuning-the-pipeline': 'details/settings',
  'add-ons/agent-skill': 'start/skill',
  'add-ons/podcast': 'use/podcast',
  'add-ons/headless-runner': 'details/command-line',
  'concepts/design-principles': 'details/run#principles',
  'concepts/pipeline': 'details/run',
  'concepts/arxiv-ingestion': 'details/papers',
  'concepts/arxiv-categories': 'details/papers#categories',
  'concepts/model-selection': 'details/settings#models',
  'reference/environment': 'details/environment',
  'reference/prompts': 'details/prompts',
  'reference/troubleshooting': 'details/troubleshooting',
};

/** The page that sends a reader to `to`, a page's name with or without an anchor. */
export function redirectPage(base, to) {
  const [page, anchor] = to.split('#');
  const address = `${base}${page}.html${anchor ? `#${anchor}` : ''}`;
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>This page has moved</title>
<meta http-equiv="refresh" content="0; url=${address}">
<link rel="canonical" href="${address}">
<p>This page has moved to <a href="${address}">${address}</a>.</p>
</html>
`;
}

export function writeRedirects(outDir, base) {
  for (const [from, to] of Object.entries(REDIRECTS)) {
    const file = path.join(outDir, `${from}.html`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, redirectPage(base, to));
  }
}
