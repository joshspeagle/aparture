// POST a request to a model provider and read the whole reply.
//
// Provider calls are not streamed, so response headers arrive when generation
// ends. Node's built-in fetch gives up on headers after 300 seconds, and that
// limit can only be changed through the undici package, which is not a
// dependency. node:https has no such limit; the caller's signal sets one.

import http from 'node:http';
import https from 'node:https';

// Routers drop connections that stay silent. TCP keep-alive probes prevent
// that, and make a dead connection fail before the caller's time limit.
const KEEP_ALIVE_MS = 30_000;

/**
 * @param {string} url
 * @param {Object} options
 * @param {Object} options.headers
 * @param {string} options.body
 * @param {AbortSignal} [options.signal]  closes the connection when it fires
 * @returns {Promise<Response>} the reply, with its body already received
 */
export function providerPost(url, { headers, body, signal }) {
  const { request } = url.startsWith('http:') ? http : https;
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method: 'POST',
      // The body is read as it arrives, so it must not be compressed.
      headers: {
        'accept-encoding': 'identity',
        ...headers,
        'content-length': Buffer.byteLength(body),
      },
      signal,
    });
    req.setSocketKeepAlive(true, KEEP_ALIVE_MS);
    req.on('error', reject);
    req.on('response', (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => {
        // Response throws on a status outside 200 to 599. An error thrown in
        // this handler would leave the promise open.
        try {
          resolve(
            new Response(chunks.length > 0 ? Buffer.concat(chunks) : null, {
              status: res.statusCode,
              headers: res.headers,
            })
          );
        } catch (cause) {
          reject(new Error(`unreadable reply, HTTP status ${res.statusCode}`, { cause }));
        }
      });
    });
    req.end(body);
  });
}
