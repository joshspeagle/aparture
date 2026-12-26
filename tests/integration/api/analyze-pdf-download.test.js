// How /api/analyze-pdf gets a paper's bytes and hands them to the model.
// arXiv, the model provider and the browser are mocked at the network edge.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { makeFigurePage, makePdf } from '../../fixtures/pdf/makePdf.js';

vi.mock('../../../lib/arxiv/spacing.js', async (original) => ({
  ...(await original()),
  ARXIV_PAGE_DELAY_MS: 5,
}));

const browser = vi.hoisted(() => ({ visited: [], open: 0, mostOpen: 0 }));
vi.mock('playwright', () => ({
  chromium: {
    launchPersistentContext: async () => {
      browser.open += 1;
      browser.mostOpen = Math.max(browser.mostOpen, browser.open);
      return {
        pages: () => [{ goto: async (url) => browser.visited.push(url) }],
        request: {
          get: async (url) => {
            browser.visited.push(url);
            return { status: () => 200, body: async () => Buffer.from('%PDF-1.4') };
          },
        },
        close: async () => {
          browser.open -= 1;
        },
      };
    },
  },
}));

vi.mock('../../../lib/llm/providerPost.js', () => ({
  providerPost: async (_url, { body }) => provider(JSON.parse(body)),
}));

import handler from '../../../pages/api/analyze-pdf.js';

const FIELD = 'A field with enough characters to pass the validation of the route.';
const answer = () =>
  Response.json({
    stop_reason: 'end_turn',
    usage: { input_tokens: 1, output_tokens: 1 },
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          summary: FIELD,
          keyFindings: FIELD,
          methodology: FIELD,
          limitations: FIELD,
          relevanceAssessment: FIELD,
          updatedScore: 7,
          keyFigure: null,
          keyFigureReason: null,
        }),
      },
    ],
  });

let arxiv;
let provider;

beforeEach(() => {
  vi.stubEnv('ACCESS_PASSWORD', 'pw');
  vi.stubEnv('CLAUDE_API_KEY', 'sk-test');
  for (const method of ['log', 'warn', 'error']) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
  Object.assign(browser, { visited: [], open: 0, mostOpen: 0 });
  arxiv = vi.fn(async () => new Response('%PDF-1.4'));
  provider = vi.fn(async () => answer());
  vi.stubGlobal('fetch', arxiv);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function analyze(pdfUrl) {
  const out = { status: 200 };
  const res = {
    status(code) {
      out.status = code;
      return res;
    },
    json(body) {
      out.body = body;
      return res;
    },
  };
  await handler(
    {
      method: 'POST',
      body: { pdfUrl, password: 'pw', model: 'claude-opus-5.5', scoringCriteria: 'profile' },
    },
    res
  );
  return out;
}

const captcha = async () => new Response('<html>captcha</html>');

describe('analyze-pdf download', () => {
  it('downloads a paper once when the model call is retried', async () => {
    provider.mockResolvedValueOnce(new Response('{}', { status: 503 }));
    const url = 'https://arxiv.org/pdf/2612.10001';
    expect((await analyze(url)).status).toBe(503);
    expect((await analyze(url)).status).toBe(200);
    expect(provider).toHaveBeenCalledTimes(2);
    expect(arxiv).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['https://arxiv.org/pdf/2612.00001', '2612.00001'],
    ['https://export.arxiv.org/pdf/2612.00002.pdf', '2612.00002'],
    ['https://export.arxiv.org/pdf/astro-ph/0601001v2.pdf', 'astro-ph/0601001v2'],
  ])('opens the right pages in the browser fallback for %s', async (url, id) => {
    arxiv.mockImplementation(captcha);
    expect((await analyze(url)).status).toBe(200);
    expect(browser.visited).toEqual([
      `https://arxiv.org/abs/${id}`,
      `https://export.arxiv.org/pdf/${id}.pdf`,
    ]);
  });

  it('opens one browser at a time on the shared profile folder', async () => {
    arxiv.mockImplementation(captcha);
    const results = await Promise.all(
      [1, 2, 3].map((i) => analyze(`https://arxiv.org/pdf/2612.2000${i}`))
    );
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(browser.visited).toHaveLength(6);
    expect(browser.mostOpen).toBe(1);
  });
});

describe('analyze-pdf with a PDF above the size limit', () => {
  // Bytes after the end-of-file marker are ignored by PDF readers.
  const large = (pdf) => Buffer.concat([pdf, Buffer.alloc(24_000_000)]);

  it('sends the extracted text, and says so in the analysis', async () => {
    const lines = Array.from({ length: 40 }, (_, i) => ({
      t: `Line ${i} of a paper about the recovered population of the survey`,
      y: 750 - 15 * i,
    }));
    arxiv.mockResolvedValue(new Response(large(makePdf(lines))));
    const { status, body } = await analyze('https://arxiv.org/pdf/2612.30001');
    expect(status).toBe(200);
    expect(body.analysis.source).toBe('text');
    const sent = JSON.stringify(provider.mock.calls[0][0]);
    expect(sent).toContain('Line 39 of a paper');
    expect(sent).not.toContain('application/pdf');
  });

  it.each([
    ['an unreadable file', '2612.30002', makeFigurePage().subarray(0, 20)],
    [
      'a scan with the stamp of arXiv',
      '2612.30003',
      makePdf([{ t: 'arXiv:2612.30003v1 [astro-ph.GA] 1 Dec 2026', y: 400 }]),
    ],
  ])('gives the size and the limit for %s, without a model call', async (_, id, pdf) => {
    arxiv.mockResolvedValue(new Response(large(pdf)));
    const { status, body } = await analyze(`https://arxiv.org/pdf/${id}`);
    expect(status).toBe(413);
    expect(body.details).toMatch(/24\.0 MB, above the limit of 23\.0 MB/);
    expect(provider).not.toHaveBeenCalled();
  });
});
