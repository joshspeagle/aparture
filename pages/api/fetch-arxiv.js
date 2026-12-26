// API route to proxy arXiv requests (avoids CORS issues)

import { proxyFailure } from '../../lib/arxiv/errors.js';
import { checkAccessPassword } from '../../lib/auth/checkAccessPassword.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { query, maxResults = 300, password } = req.body ?? {};

  if (!checkAccessPassword(password)) {
    return res.status(401).json({ error: 'Invalid password' });
  }

  if (!query) {
    return res.status(400).json({ error: 'Query is required' });
  }

  try {
    // No sortBy/sortOrder: arXiv's user manual flags sorted queries as more
    // likely to time out or be throttled. The pipeline sorts client-side.
    const params = new URLSearchParams({
      search_query: query,
      start: 0,
      max_results: maxResults,
    });

    const url = `https://export.arxiv.org/api/query?${params.toString()}`;

    console.log(`Proxying arXiv request: ${query}`);

    const headers = {
      'User-Agent': 'Aparture/1.0 (arXiv paper discovery tool)',
    };
    const contactEmail = process.env.ARXIV_CONTACT_EMAIL;
    if (contactEmail) {
      headers.From = contactEmail;
    }

    // A stalled upstream would otherwise pin this route for undici's ~5 min
    // default; an Atom page normally returns in seconds.
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });

    if (response.status === 429 || response.status >= 500) {
      const retryAfter = response.headers.get('retry-after');
      console.warn(`arXiv ${response.status}${retryAfter ? `, Retry-After: ${retryAfter}` : ''}`);
      return res.status(429).json({
        error: response.status === 429 ? 'arXiv rate limit' : `arXiv ${response.status}`,
        upstreamStatus: response.status,
        retryAfter: retryAfter ? Number(retryAfter) || null : null,
      });
    }

    if (!response.ok) {
      return res.status(500).json({ error: `arXiv API returned ${response.status}` });
    }

    const text = await response.text();

    res.status(200).json({ xml: text });
  } catch (error) {
    console.error('arXiv proxy error:', error);
    const { status, body } = proxyFailure(error);
    res.status(status).json(body);
  }
}
