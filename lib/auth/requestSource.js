// Tells the app's own requests from those of another web page in the user's
// browser. A page on any site can make the browser send a request to
// http://localhost:3000, so binding to 127.0.0.1 does not keep it out.
//
// Browsers set Sec-Fetch-Site and Origin themselves, and a page cannot change
// either. Sec-Fetch-Site comes first because it stays right behind a proxy that
// rewrites Host, but browsers leave it out over plain HTTP to another machine,
// where Origin is compared with Host. A request with neither header does not
// come from a page (a script, curl) and passes on to the password check.

const METHODS_WITH_BODY = new Set(['POST', 'PUT', 'PATCH']);

function isSameHost(origin, host) {
  try {
    const { protocol, host: originHost } = new URL(origin);
    // Parsing Host with the origin's scheme drops a default port.
    return originHost !== '' && originHost === new URL(`${protocol}//${host}`).host;
  } catch {
    return false; // no Host, or `Origin: null` from a sandboxed frame
  }
}

function isFromAnotherSite(headers) {
  const site = headers.get('sec-fetch-site');
  if (site) return site !== 'same-origin' && site !== 'none';
  const origin = headers.get('origin');
  if (!origin) return false;
  // A page cannot add X-Forwarded-Host to a cross-site request without a
  // preflight, which the API never grants.
  return !['host', 'x-forwarded-host'].some((name) =>
    isSameHost(origin, headers.get(name)?.split(',')[0].trim())
  );
}

/**
 * Decide whether a request to an API route may go on to its handler.
 *
 * @param {string} method
 * @param {Headers} headers
 * @returns {{status: number, error: string} | null} The refusal, or null.
 */
export function refuseRequest(method, headers) {
  if (isFromAnotherSite(headers)) {
    return { status: 403, error: 'Requests from another site are not allowed' };
  }
  // A plain HTML form can send every other type without a preflight, and an
  // old browser may send it without either header above.
  const type = headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (METHODS_WITH_BODY.has(method) && type !== 'application/json') {
    return { status: 415, error: 'Content-Type must be application/json' };
  }
  return null;
}
