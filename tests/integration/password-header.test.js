// x-aparture-password header codec, end-to-end (C3).
//
// fetch() rejects header values with chars above U+00FF (ByteString
// constraint), so the client percent-encodes the password and the routes
// decode it before checkAccessPassword. A non-Latin1 password must
// round-trip through the header-authenticated GET paths, and a malformed
// %-sequence must read as a WRONG password (401), never throw.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import os from 'os';
import path from 'path';
import fs from 'fs/promises';
import dailyHandler from '../../pages/api/daily.js';
import episodeHandler from '../../pages/api/episodes/[id].js';
import memoryHandler from '../../pages/api/memory.js';
import namedModelsHandler from '../../pages/api/named-models.js';
import { encodePasswordHeader } from '../../lib/auth/passwordHeader.js';

const NON_LATIN1_PASSWORD = 'pä密🔑';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aparture-pw-header-'));
  process.env.APARTURE_REPORTS_DIR = tmpDir;
  process.env.ACCESS_PASSWORD = NON_LATIN1_PASSWORD;
});

afterEach(async () => {
  delete process.env.APARTURE_REPORTS_DIR;
  delete process.env.ACCESS_PASSWORD;
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function mockReqRes({ method = 'GET', body, query = {}, headers = {} } = {}) {
  const req = { method, body, query, headers };
  const state = { statusCode: 200, jsonBody: undefined };
  const res = {
    status(code) {
      state.statusCode = code;
      return this;
    },
    json(data) {
      state.jsonBody = data;
      return this;
    },
  };
  return { req, res, getResponse: () => state };
}

const SCRIPT = {
  title: 'One paper',
  chapters: [
    {
      title: 'The paper',
      paperIds: ['2607.00001'],
      turns: [
        { speaker: 'A', text: 'This is the paper [[2607.00001]].' },
        { speaker: 'B', text: 'What did they measure?' },
      ],
    },
  ],
};

describe('x-aparture-password header — non-Latin1 password round-trip', () => {
  it('encodes to a ByteString-safe value the routes decode back', async () => {
    const headerValue = encodePasswordHeader(NON_LATIN1_PASSWORD);
    // Sanity: the encoded value must be transportable through fetch headers.
    expect([...headerValue].every((c) => c.charCodeAt(0) <= 0xff)).toBe(true);

    // Save via the body path (unaffected by the header constraint).
    const put = mockReqRes({
      method: 'PUT',
      query: { id: 'pw-header-entry' },
      body: { password: NON_LATIN1_PASSWORD, prepared: { script: SCRIPT, date: '2026-07-15' } },
    });
    await episodeHandler(put.req, put.res);
    expect(put.getResponse()).toEqual({ statusCode: 200, jsonBody: { ok: true } });

    // GET back through the header-auth path.
    const get = mockReqRes({
      query: { id: 'pw-header-entry' },
      headers: { 'x-aparture-password': headerValue },
    });
    await episodeHandler(get.req, get.res);
    expect(get.getResponse().statusCode).toBe(200);
    expect(get.getResponse().jsonBody.held).toMatchObject({ date: '2026-07-15', script: SCRIPT });
  });

  it('the named-models route decodes the header the same way', async () => {
    const get = mockReqRes({
      headers: { 'x-aparture-password': encodePasswordHeader(NON_LATIN1_PASSWORD) },
    });
    await namedModelsHandler(get.req, get.res);
    expect(get.getResponse().statusCode).toBe(200);
    expect(get.getResponse().jsonBody).toHaveProperty('models');
  });

  it('a wrong password in the header is a 401', async () => {
    const get = mockReqRes({
      query: { id: 'whatever' },
      headers: { 'x-aparture-password': 'wrong-password' },
    });
    await episodeHandler(get.req, get.res);
    expect(get.getResponse().statusCode).toBe(401);
  });
});

describe('x-aparture-password header — malformed encoding', () => {
  it.each([
    ['named-models', async (r) => namedModelsHandler(r.req, r.res), {}],
    ['daily', async (r) => dailyHandler(r.req, r.res), {}],
    ['memory', async (r) => memoryHandler(r.req, r.res), {}],
    ['episodes [id]', async (r) => episodeHandler(r.req, r.res), { id: 'abc' }],
  ])('%s: a malformed percent-sequence is a 401, not a throw', async (_label, invoke, query) => {
    const bad = mockReqRes({
      method: 'GET',
      query,
      headers: { 'x-aparture-password': '%E0%A4%A' },
    });
    await expect(invoke(bad)).resolves.not.toThrow();
    expect(bad.getResponse().statusCode).toBe(401);
  });
});
