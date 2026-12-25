import http from 'node:http';
import { PROVIDERS } from '../../lib/llm/providers.js';

/**
 * Starts a local server in place of the model providers and points PROVIDERS at
 * it. `reply(req, res, body)` answers each request. Returns a function that closes
 * the server and restores the real addresses.
 */
export async function startProviderServer(reply) {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => reply(req, res, body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const original = Object.entries(PROVIDERS).map(([name, cfg]) => [name, cfg.baseUrl]);
  for (const [name] of original) {
    PROVIDERS[name].baseUrl = `http://127.0.0.1:${server.address().port}/${name}`;
  }
  return async () => {
    for (const [name, baseUrl] of original) PROVIDERS[name].baseUrl = baseUrl;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  };
}
