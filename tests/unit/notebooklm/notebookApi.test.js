import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  credentialsPath,
  getNotebookCredentials,
} from '../../../lib/notebooklm/googleCredentials.js';
import { createNotebookClient, fillNotebook } from '../../../lib/notebooklm/notebookApi.js';

const reply = (body, { status = 200, headers = {} } = {}) => ({
  ok: status < 400,
  status,
  headers: new Headers(headers),
  json: async () => body,
  text: async () => JSON.stringify(body),
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('getNotebookCredentials', () => {
  let file;
  const save = (json) => fs.writeFileSync(file, JSON.stringify(json));
  const signedIn = {
    type: 'authorized_user',
    client_id: 'id',
    client_secret: 'secret',
    refresh_token: 'refresh',
    quota_project_id: 'my-project',
  };
  const token = {
    access_token: 'token',
    scope:
      'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/notebook',
  };

  beforeEach(() => {
    file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'adc-')), 'adc.json');
    vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', file);
    vi.stubEnv('GOOGLE_CLOUD_PROJECT', '');
  });
  afterEach(() => fs.rmSync(path.dirname(file), { recursive: true }));

  it('trades the saved sign-in for an access token', async () => {
    save(signedIn);
    const fetchMock = vi.fn(async () => reply(token));
    vi.stubGlobal('fetch', fetchMock);
    expect(await getNotebookCredentials()).toEqual({
      accessToken: 'token',
      projectId: 'my-project',
    });
    const [url, { body }] = fetchMock.mock.calls[0];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    expect(body.get('refresh_token')).toBe('refresh');
  });

  it.each([
    ['no sign-in', null, token, /no Google sign-in/],
    ['a service account', { type: 'service_account' }, token, /personal Google account/],
    ['no project', { ...signedIn, quota_project_id: undefined }, token, /set-quota-project/],
    ['a sign-in without the notebook scope', signedIn, { ...token, scope: 'x' }, /does not cover/],
  ])('says what to do about %s', async (_, saved, answer, message) => {
    if (saved) save(saved);
    vi.stubGlobal('fetch', async () => reply(answer));
    await expect(getNotebookCredentials()).rejects.toMatchObject({
      name: 'NotebookSetupError',
      message: expect.stringMatching(message),
    });
  });

  it('never repeats what an unreadable sign-in file holds', async () => {
    fs.writeFileSync(file, 'refresh-token-1234');
    const err = await getNotebookCredentials().catch((e) => e);
    expect(err.name).toBe('NotebookSetupError');
    expect(err.message).not.toContain('refresh-token');
  });

  it('says when the sign-in has expired', async () => {
    save(signedIn);
    vi.stubGlobal('fetch', async () => reply({ error: 'invalid_grant' }, { status: 400 }));
    await expect(getNotebookCredentials()).rejects.toThrow(/expired/);
  });

  it('looks where gcloud keeps the file on each system', () => {
    expect(credentialsPath({}, 'linux')).toBe(
      path.join(os.homedir(), '.config/gcloud/application_default_credentials.json')
    );
    expect(credentialsPath({ APPDATA: 'C:/Users/x/AppData' }, 'win32')).toContain('AppData');
    expect(credentialsPath({ CLOUDSDK_CONFIG: '/cfg' }, 'linux')).toMatch(/^\/cfg/);
  });
});

describe('fillNotebook', () => {
  const sleep = vi.fn(async () => {});
  const client = () => createNotebookClient({ accessToken: 't', projectId: 'p', sleep });
  beforeEach(() => sleep.mockClear());

  it('creates the notebook, adds each file as Markdown, and waits until they are read', async () => {
    const calls = [];
    let polls = 0;
    vi.stubGlobal('fetch', async (url, request) => {
      calls.push([request.method, url, request.body && JSON.parse(request.body), request.headers]);
      if (request.method === 'GET') {
        polls += 1;
        return reply({
          sources: [{ name: 'notebooks/n/sources/s', state: polls < 3 ? 'PROCESSING' : 'ACTIVE' }],
        });
      }
      if (url.endsWith('/notebooks')) return reply({ name: 'notebooks/n' });
      return reply({ name: 'notebooks/n/sources/s', state: 'PROCESSING' });
    });
    const sources = await fillNotebook(client(), {
      title: 'Aparture briefing, 2026-12-25',
      files: { 'briefing.md': '# Briefing' },
    });
    expect(sources).toEqual([{ file: 'briefing.md', state: 'ACTIVE', error: null }]);
    expect(calls[0].slice(0, 3)).toEqual([
      'POST',
      'https://notebook.googleapis.com/v1/notebooks',
      { display_name: 'Aparture briefing, 2026-12-25' },
    ]);
    expect(calls[0][3]).toMatchObject({ authorization: 'Bearer t', 'x-goog-user-project': 'p' });
    expect(calls[1].slice(0, 3)).toEqual([
      'POST',
      'https://notebook.googleapis.com/v1/notebooks/n/sources',
      {
        display_name: 'briefing.md',
        mime_type: 'text/markdown',
        text_content: { content: '# Briefing' },
      },
    ]);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([2000, 3000, 4500]);
    expect(calls.at(-1)[1]).toMatch(/\/v1\/notebooks\/n\/sources\?pageSize=100$/);
  });

  it('reports a file that was refused and still adds the rest', async () => {
    vi.stubGlobal('fetch', async (url, request) => {
      if (url.endsWith('/notebooks')) return reply({ name: 'notebooks/n' });
      if (JSON.parse(request.body).display_name === 'bad.md') {
        return reply({ error: { message: 'too large' } }, { status: 400 });
      }
      return reply({ name: 'notebooks/n/sources/s', state: 'ACTIVE' });
    });
    expect(
      await fillNotebook(client(), { title: 't', files: { 'bad.md': 'x', 'good.md': 'y' } })
    ).toEqual([
      { file: 'bad.md', state: 'FAILED', error: expect.stringContaining('too large') },
      { file: 'good.md', state: 'ACTIVE', error: null },
    ]);
  });

  it('gives up waiting after half a minute', async () => {
    vi.stubGlobal('fetch', async (url) =>
      url.endsWith('/notebooks')
        ? reply({ name: 'notebooks/n' })
        : reply({ name: 'notebooks/n/sources/s', state: 'PROCESSING' })
    );
    const [source] = await fillNotebook(client(), { title: 't', files: { 'a.md': 'x' } });
    expect(source.state).toBe('PROCESSING');
    const waited = sleep.mock.calls.reduce((n, [ms]) => n + ms, 0);
    expect(waited).toBeGreaterThanOrEqual(30_000);
    expect(waited).toBeLessThan(45_000);
  });

  it('retries a rate limit and never another failure, which could leave a second notebook', async () => {
    const replies = [
      reply({}, { status: 429, headers: { 'retry-after': '7' } }),
      reply({ name: 'notebooks/n' }),
    ];
    vi.stubGlobal('fetch', async () => replies.shift());
    await client().createNotebook('t');
    expect(sleep).toHaveBeenCalledExactlyOnceWith(7000);

    const fetchMock = vi.fn(async () => reply({ error: { message: 'oops' } }, { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(client().createNotebook('t')).rejects.toThrow('503: oops');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('aborts promptly while sleeping during 429 retry and skips missing source names', async () => {
    const controller = new AbortController();
    vi.stubGlobal('fetch', async () =>
      reply({}, { status: 429, headers: { 'retry-after': '10' } })
    );
    const fastClient = createNotebookClient({
      accessToken: 't',
      projectId: 'p',
      signal: controller.signal,
    });
    const started = Date.now();
    const timer = setTimeout(() => controller.abort(new Error('gone')), 20);
    await expect(fastClient.createNotebook('t')).rejects.toThrow(/aborted/i);
    clearTimeout(timer);
    expect(Date.now() - started).toBeLessThan(1000);

    const listSleep = vi.fn(async () => {});
    vi.stubGlobal('fetch', async (url) => {
      if (url.endsWith('/notebooks')) return reply({ name: 'notebooks/n' });
      if (url.includes('/sources?')) {
        return reply({
          sources: [{ state: 'ACTIVE' }, { name: 'notebooks/n/sources/s1', state: 'ACTIVE' }],
        });
      }
      return reply({ name: 'notebooks/n/sources/s1', state: 'PROCESSING' });
    });
    const [src] = await fillNotebook(
      createNotebookClient({ accessToken: 't', projectId: 'p', sleep: listSleep }),
      { title: 't', files: { 'a.md': 'x' } }
    );
    expect(src.state).toBe('ACTIVE');
  });

  it('rethrows abort errors from fillNotebook instead of recording FAILED', async () => {
    const controller = new AbortController();
    const abortClient = createNotebookClient({
      accessToken: 't',
      projectId: 'p',
      signal: controller.signal,
    });
    vi.stubGlobal('fetch', async (url) => {
      if (url.endsWith('/notebooks')) {
        controller.abort(new Error('disconnect'));
        return reply({ name: 'notebooks/n' });
      }
      throw new Error('should not be reached');
    });
    await expect(
      fillNotebook(abortClient, { title: 't', files: { 'a.md': 'x' } })
    ).rejects.toThrow();
  });

  it.each([
    [403, 'WORKSPACE_ACCOUNT_NOT_SUPPORTED', /personal Google accounts only/],
    [404, 'Account not found for user.', /never opened Gemini Notebook/],
    [403, 'SERVICE_DISABLED', /--project=p/],
  ])('explains %s %s', async (status, message, expected) => {
    vi.stubGlobal('fetch', async () => reply({ error: { message } }, { status }));
    await expect(client().createNotebook('t')).rejects.toMatchObject({
      name: 'NotebookSetupError',
      message: expect.stringMatching(expected),
    });
  });
});
