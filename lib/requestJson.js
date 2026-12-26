import { encodePasswordHeader } from './auth/passwordHeader.js';

// Requests to the app's own routes. A refusal is an error with the route's words.

async function requestJson(url, options) {
  const res = await fetch(url, options);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body;
}

export const getJson = (url, password) =>
  requestJson(url, { headers: { 'x-aparture-password': encodePasswordHeader(password) } });

export const postJson = (url, password, body) =>
  requestJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password, ...body }),
  });
