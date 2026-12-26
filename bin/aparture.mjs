#!/usr/bin/env node
// Headless Aparture runner. Runs pipeline steps from Node without the web
// app, reusing lib/ and the API route handlers in-process. Documented in
// docs/add-ons/headless-runner.md.
//
//   node bin/aparture.mjs fetch --categories stat.ML,astro-ph.GA --days 1 --out run/candidates.json
//   node bin/aparture.mjs help
//
// Every command except choose and brief writes JSON to --out (or stdout), and logs go to stderr,
// so stdout stays machine-readable.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// stdout carries only command output. Route handlers log with console.log,
// so send those lines to stderr with the rest of the progress log.
console.log = (...args) => console.error(...args);

// lib/ is ESM without "type": "module" in package.json (postcss.config.js
// is CommonJS), so Node detects the syntax per file and warns once per
// file. The warning is noise here.
const emitWarning = process.emitWarning.bind(process);
process.emitWarning = (warning, ...rest) => {
  const code = typeof rest[0] === 'object' ? rest[0]?.code : rest[1];
  if (code === 'MODULE_TYPELESS_PACKAGE_JSON') return;
  emitWarning(warning, ...rest);
};

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
    } else if (rest[i + 1] !== undefined && !rest[i + 1].startsWith('--')) {
      flags[arg.slice(2)] = rest[++i];
    } else {
      flags[arg.slice(2)] = true;
    }
  }
  return { command, flags };
}

const log = (...args) => console.error('[aparture]', ...args);

function readJson(file, fallback) {
  if (!file || !fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeOut(file, data) {
  const text = typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`;
  if (!file) {
    process.stdout.write(text);
    return;
  }
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, text);
  log(`wrote ${file}`);
}

function list(value) {
  if (!value || value === true) return [];
  return String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

// File name for a paper. Old-style ids hold a slash (hep-th/9901001).
const fileStem = (id) => id.replaceAll('/', '_');

export function paperLinks(id) {
  return {
    abs: `https://arxiv.org/abs/${id}`,
    pdf: `https://arxiv.org/pdf/${id}`,
    html: `https://arxiv.org/html/${id}`,
    alphaxiv: `https://www.alphaxiv.org/abs/${id}`,
  };
}

// --- fetch -----------------------------------------------------------------

async function cmdFetch(flags) {
  const { buildHarvestWindow } = await import('../lib/arxiv/window.js');
  const {
    announcementDaysSince,
    coverageOf,
    coveredThrough,
    formatCoverage,
    withoutCaughtUpRepeats,
  } = await import('../lib/arxiv/coverage.js');
  const { harvestHere } = await import('../lib/headless/harvestHere.js');
  const { applyDedupe } = await import('../lib/analyzer/applyDedupe.js');

  const config = readJson(flags.config, {});
  // The runner's config.json says `categories`; the app's config says
  // `selectedCategories`. Accept either.
  config.selectedCategories ??= config.categories;
  if (flags.categories) config.selectedCategories = list(flags.categories);
  if (flags.days) config.daysBack = Number(flags.days);
  if (flags.semantics) config.arxivWindowSemantics = flags.semantics;
  // The localStorage cache doesn't exist under Node.
  config.arxivCacheTtlMinutes = 0;
  if (!config.selectedCategories?.length) {
    throw new Error('fetch: pass --categories a,b,c or --config <file> with selectedCategories');
  }

  const now = flags.now ? new Date(flags.now) : new Date();
  const seenIndex = readJson(flags.seen, {});
  const window = buildHarvestWindow(config, {
    now,
    coveredThrough: coveredThrough(seenIndex),
    latestOnly: flags['latest-only'] === true,
  });
  log(
    `harvesting ${window.selectedSubcategories.length} categories, ` +
      (window.since
        ? `papers announced since ${window.since} ` +
          `(about ${announcementDaysSince(window.since, window.today)} announcements)`
        : `the newest ${window.targetDaysBack} announcement(s)`)
  );

  const result = await harvestHere(window, { log });

  const keepDuplicates = flags['keep-duplicates'] === true;
  const found = keepDuplicates
    ? withoutCaughtUpRepeats(result.papers, seenIndex, result.coverage)
    : result.papers;
  const dedupe = applyDedupe(found, seenIndex, !keepDuplicates);

  const perCategory = {};
  for (const p of dedupe.kept) {
    perCategory[p.fetchedCategory] = (perCategory[p.fetchedCategory] ?? 0) + 1;
  }
  const coverage = coverageOf(dedupe.kept, result.coverage);
  const announced = coverage?.from ? formatCoverage(coverage.from, coverage.to) : '-';
  const v1Dates = [...new Set(dedupe.kept.map((p) => p.published.slice(0, 10)))].sort();

  const out = {
    generatedAt: new Date().toISOString(),
    window,
    coverage,
    modeUsed: result.modeUsed,
    v1Dates,
    counts: {
      harvested: result.papers.length,
      duplicates: dedupe.matched,
      kept: dedupe.kept.length,
    },
    perCategory,
    fillups: result.fillups,
    truncated: result.truncated,
    papers: dedupe.kept.map((p) => ({ ...p, links: paperLinks(p.id) })),
  };
  log(
    `${out.counts.kept} papers (announced ${announced}; ` +
      `${out.counts.duplicates} duplicates removed; mode ${result.modeUsed})`
  );
  writeOut(flags.out, out);

  // Optional: numbered plain-text chunks for parallel reading (one file per
  // chunk), so triage workers each get an even slice.
  if (flags.chunks) {
    const n = Math.max(1, Number(flags.chunks));
    const dir = flags['chunk-dir'] ?? path.join(path.dirname(flags.out ?? '.'), 'chunks');
    fs.mkdirSync(dir, { recursive: true });
    // An earlier fetch may have written more chunks, and triage reads them all.
    for (const f of fs.readdirSync(dir)) {
      if (/^chunk-\d+\.md$/.test(f)) fs.rmSync(path.join(dir, f));
    }
    const size = Math.ceil(out.papers.length / n);
    for (let c = 0; c < n; c++) {
      const slice = out.papers.slice(c * size, (c + 1) * size);
      if (slice.length === 0) continue;
      const text = slice
        .map(
          (p) =>
            `## ${p.id}\n${p.title}\n[${p.categories.join(', ')}] ` +
            `${p.authors.slice(0, 4).join(', ')}${p.authors.length > 4 ? ' et al.' : ''}\n\n${p.abstract}\n`
        )
        .join('\n');
      fs.writeFileSync(path.join(dir, `chunk-${String(c + 1).padStart(2, '0')}.md`), text);
    }
    log(`wrote ${n} chunk(s) to ${dir}`);
  }
}

// --- enrich ----------------------------------------------------------------

// Plain text from a PDF via poppler's pdftotext when it is installed, so
// quotes from PDF-only papers can still be checked. Returns null otherwise.
function pdfToText(pdfPath) {
  try {
    const out = execFileSync('pdftotext', ['-q', '-enc', 'UTF-8', pdfPath, '-'], {
      timeout: 60_000,
      maxBuffer: 64 * 1024 * 1024,
    });
    const text = out
      .toString('utf8')
      .replace(/[ \t]+\n/g, '\n')
      .trim();
    return text.length > 500 ? text : null;
  } catch {
    return null;
  }
}

// arxiv.org asks crawlers for 15 s between requests (robots.txt). Tests and
// one-off debugging can pass --spacing-ms to shorten it.
function pageSpacing(flags, defaultSpacing) {
  if (flags['spacing-ms'] === undefined) return defaultSpacing;
  const ms = Number(flags['spacing-ms']);
  if (!/^\d+$/.test(flags['spacing-ms'])) {
    throw new Error('--spacing-ms takes a whole number of milliseconds.');
  }
  return () => ms;
}

function paperMarkdown(meta, parsed, { withAppendix }) {
  const lines = [
    `# ${meta.title}`,
    '',
    `arXiv: ${meta.id} · v1 ${meta.published} · ${meta.categories.join(', ')}`,
    `Authors: ${meta.authors.join(', ')}`,
  ];
  if (parsed?.license) lines.push(`License: ${parsed.license}`);
  lines.push('', '## Abstract', '', meta.abstract, '');
  if (parsed?.ok) {
    if (parsed.figures.length) {
      lines.push('## Figures', '');
      for (const f of parsed.figures) {
        lines.push(`- ${f.label ?? f.id}: ${f.caption}${f.inlineSvg ? ' (vector figure)' : ''}`);
      }
      lines.push('');
    }
    if (parsed.tables.length) {
      lines.push('## Tables', '');
      for (const t of parsed.tables) lines.push(`- ${t.label ?? t.id}: ${t.caption}`);
      lines.push('');
    }
    for (const s of parsed.sections) {
      if (s.appendix && !withAppendix) continue;
      lines.push(`## ${s.heading}`, '', s.text, '');
    }
    const skipped = parsed.sections.filter((s) => s.appendix && !withAppendix);
    if (skipped.length) {
      lines.push(`(Appendices omitted: ${skipped.map((s) => s.heading).join('; ')})`, '');
    }
  }
  return lines.join('\n');
}

async function cmdEnrich(flags) {
  const { arxivHeaders } = await import('../lib/arxiv/headers.js');
  const { ensureDomParser } = await import('../lib/headless/runtime.js');
  const { parseArxivHtml } = await import('../lib/arxiv/html.js');
  const { arxivPageSpacingMs, arxivSleep } = await import('../lib/arxiv/spacing.js');
  await ensureDomParser();
  const spacing = pageSpacing(flags, arxivPageSpacingMs);

  const candidates = readJson(flags.in, null);
  if (!candidates?.papers) throw new Error('enrich: --in <candidates.json> is required');
  const ids = flags['ids-file']
    ? list(fs.readFileSync(flags['ids-file'], 'utf8').replace(/\s+/g, ','))
    : list(flags.ids);
  if (ids.length === 0) throw new Error('enrich: pass --ids a,b,c or --ids-file <file>');
  const outDir = flags['out-dir'] ?? 'enriched';
  const figureCount = flags.figures ? Number(flags.figures) : 0;
  const withAppendix = flags['with-appendix'] === true;
  fs.mkdirSync(outDir, { recursive: true });

  const byId = new Map(candidates.papers.map((p) => [p.id, p]));
  const summary = [];
  let first = true;
  const politely = async () => {
    if (!first) await arxivSleep(spacing());
    first = false;
  };

  for (const id of ids) {
    const meta = byId.get(id);
    if (!meta) {
      log(`${id}: not in candidates, skipped`);
      summary.push({ id, ok: false, reason: 'not in candidates' });
      continue;
    }
    await politely();
    let parsed = null;
    try {
      const res = await fetch(meta.links.html, {
        headers: arxivHeaders(),
        signal: AbortSignal.timeout(60_000),
      });
      if (res.ok) parsed = parseArxivHtml(await res.text(), { id, url: res.url });
      else parsed = { ok: false, reason: `HTML ${res.status}` };
    } catch (err) {
      parsed = { ok: false, reason: err.message };
    }

    let pdfPath = null;
    let pdfText = null;
    let pdfFigures = [];
    if (!parsed.ok) {
      // No HTML rendering: keep the PDF so a reader can open it directly.
      await politely();
      try {
        const res = await fetch(meta.links.pdf, {
          headers: arxivHeaders(),
          signal: AbortSignal.timeout(90_000),
        });
        const buf = Buffer.from(await res.arrayBuffer());
        if (res.ok && buf.subarray(0, 5).toString() === '%PDF-') {
          pdfPath = path.join(outDir, `${fileStem(id)}.pdf`);
          fs.writeFileSync(pdfPath, buf);
          pdfText = pdfToText(pdfPath);
          // The captions stand in for the HTML figure list; render crops
          // the chosen one from the PDF (lib/figures/cropFigure.js).
          const { listFigures } = await import('../lib/figures/cropFigure.js');
          pdfFigures = (await listFigures(buf)).map((f) => ({ ...f, images: [], source: 'pdf' }));
        }
      } catch (err) {
        log(`${id}: PDF fallback failed: ${err.message}`);
      }
    }

    const figureFiles = [];
    if (parsed.ok && figureCount > 0) {
      const figDir = path.join(outDir, 'figures', fileStem(id));
      for (const fig of parsed.figures.filter((f) => f.images.length).slice(0, figureCount)) {
        const src = fig.images[0];
        await politely();
        try {
          const res = await fetch(src, {
            headers: arxivHeaders(),
            signal: AbortSignal.timeout(60_000),
          });
          if (!res.ok) continue;
          fs.mkdirSync(figDir, { recursive: true });
          const file = path.join(
            figDir,
            `${fig.id}${path.extname(new URL(src).pathname) || '.png'}`
          );
          fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
          figureFiles.push({ id: fig.id, label: fig.label, file, src });
        } catch (err) {
          log(`${id}: figure ${fig.id} failed: ${err.message}`);
        }
      }
    }

    const record = {
      id,
      htmlAvailable: parsed.ok,
      reason: parsed.ok ? null : parsed.reason,
      license: parsed.ok ? parsed.license : (meta.license ?? null),
      wordCount: parsed.ok ? parsed.wordCount : null,
      figures: parsed.ok ? parsed.figures : pdfFigures,
      tables: parsed.ok ? parsed.tables : [],
      figureFiles,
      pdfPath,
      textPath: path.join(outDir, `${fileStem(id)}.md`),
      links: meta.links,
    };
    record.textSource = parsed.ok ? 'html' : pdfText ? 'pdf' : 'abstract';
    fs.writeFileSync(
      record.textPath,
      paperMarkdown(meta, parsed, { withAppendix }) +
        (pdfText ? `\n## Full text (extracted from PDF)\n\n${pdfText}\n` : '')
    );
    fs.writeFileSync(
      path.join(outDir, `${fileStem(id)}.json`),
      `${JSON.stringify(record, null, 2)}\n`
    );
    log(
      `${id}: ${parsed.ok ? `HTML ${record.wordCount} words, ${record.figures.length} figures` : `no HTML (${parsed.reason})${pdfPath ? ', PDF saved' : ''}`}`
    );
    summary.push({
      id,
      ok: parsed.ok || Boolean(pdfPath),
      htmlAvailable: parsed.ok,
      figures: record.figures.length,
      figureFiles: figureFiles.length,
      textPath: record.textPath,
      pdfPath,
    });
  }
  writeOut(flags.out, { generatedAt: new Date().toISOString(), outDir, papers: summary });
}

// --- validate --------------------------------------------------------------

function readJsonl(file) {
  if (!file || !fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

function readText(file) {
  return file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

function triagedPapers(runDir) {
  const dir = path.join(runDir, 'triage');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => readJson(path.join(dir, f), { papers: [] }).papers ?? []);
}

// References a briefing may cite in `becauseRefs`: the arXiv id of any
// feedback event, and "comment <date>" / "answer <qid> <date>" handles.
export function feedbackRefSet(events) {
  const refs = new Set();
  for (const e of events) {
    if (e.id) refs.add(e.id);
    if (e.type === 'comment' && e.date) refs.add(`comment ${e.date}`);
    if (e.type === 'answer' && e.question && e.date) refs.add(`answer ${e.question} ${e.date}`);
  }
  return refs;
}

async function cmdValidate(flags) {
  const { validateBriefingV2 } = await import('../lib/briefing/v2/validate.js');
  const runDir = flags.run;
  const stateDir = flags.state ?? path.resolve(runDir, '..', '..');
  if (!runDir) throw new Error('validate: --run <run dir> is required');

  const briefing = readJson(flags.briefing ?? path.join(runDir, 'briefing.json'), null);
  if (!briefing) throw new Error('validate: no briefing.json in the run directory');
  const candidates = readJson(path.join(runDir, 'candidates.json'), { papers: [] });
  const selection = readJson(path.join(runDir, 'selection.json'), { read: [] });
  const triaged = triagedPapers(runDir);

  const papersDir = path.join(runDir, 'papers');
  const paperText = new Map();
  const figureIds = new Map();
  for (const { id } of selection.read) {
    const text = readText(path.join(papersDir, `${fileStem(id)}.md`));
    if (text) paperText.set(id, text);
    const rec = readJson(path.join(papersDir, `${fileStem(id)}.json`), null);
    figureIds.set(id, new Set((rec?.figures ?? []).map((f) => f.id)));
  }

  const feedback = readJsonl(path.join(stateDir, 'feedback.jsonl'));
  const result = validateBriefingV2(briefing, {
    readIds: new Set(selection.read.map((r) => r.id)),
    nearMissPool: new Set(
      triaged.filter((t) => t.verdict === 'YES' || t.verdict === 'MAYBE').map((t) => t.id)
    ),
    titles: new Map(candidates.papers.map((p) => [p.id, p.title])),
    paperText,
    figureIds,
    feedbackRefs: feedbackRefSet(feedback),
    targets: {
      profile: readText(path.join(stateDir, 'profile.md')),
      learned: readText(path.join(stateDir, 'learned.md')),
    },
    otherText: [...candidates.papers.map((p) => p.abstract), JSON.stringify(feedback)].join('\n'),
  });
  for (const e of result.errors) log(`error: ${e}`);
  for (const w of result.warnings) log(`warning: ${w}`);
  log(result.ok ? `valid: ${JSON.stringify(result.stats)}` : `${result.errors.length} error(s)`);
  writeOut(flags.out ?? path.join(runDir, 'validation.json'), {
    checkedAt: new Date().toISOString(),
    ...result,
  });
  if (!result.ok) process.exitCode = 1;
}

// --- render ----------------------------------------------------------------

const FIGURE_MAX_BYTES = 2_500_000;
const FIGURES_TOTAL_BYTES = 10_000_000;

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

async function cmdRender(flags) {
  const { renderBriefingHtml } = await import('../lib/briefing/v2/render.js');
  const { figureReuseAllowed } = await import('../lib/arxiv/license.js');
  const { arxivHeaders } = await import('../lib/arxiv/headers.js');
  const { normalizeForQuote } = await import('../lib/briefing/v2/validate.js');
  const { arxivPageSpacingMs, arxivSleep } = await import('../lib/arxiv/spacing.js');
  const spacing = pageSpacing(flags, arxivPageSpacingMs);
  const runDir = flags.run;
  if (!runDir) throw new Error('render: --run <run dir> is required');
  const stateDir = flags.state ?? path.resolve(runDir, '..', '..');
  const briefing = readJson(path.join(runDir, 'briefing.json'), null);
  if (!briefing) throw new Error('render: no briefing.json in the run directory');
  const validation = readJson(path.join(runDir, 'validation.json'), null);
  if (validation && !validation.ok) {
    log('warning: rendering a briefing that failed validation (do not publish it)');
  }
  const candidates = readJson(path.join(runDir, 'candidates.json'), { papers: [] });
  const selection = readJson(path.join(runDir, 'selection.json'), {});
  const { readAuditRounds, summarizeAuditRounds } =
    await import('../lib/briefing/v2/auditSummary.js');
  const auditSummary = summarizeAuditRounds(readAuditRounds(runDir));
  const config = readJson(path.join(stateDir, 'config.json'), {});
  const papersDir = path.join(runDir, 'papers');
  const byId = new Map(candidates.papers.map((p) => [p.id, p]));

  const meta = new Map();
  const figures = new Map();
  const licenses = new Map();
  const quoteChecked = new Set();
  const context = new Map();
  let budget = FIGURES_TOTAL_BYTES;
  let fetched = 0;

  for (const p of briefing.papers) {
    const cand = byId.get(p.id);
    const stem = fileStem(p.id);
    const rec = readJson(path.join(papersDir, `${stem}.json`), null);
    const report = readJson(path.join(runDir, 'reports', `${stem}.json`), null);
    const links = { ...(cand?.links ?? {}) };
    if (report?.code?.url) links.code = report.code.url;
    meta.set(p.id, { links, categories: cand?.categories ?? [] });
    if (rec?.license) licenses.set(p.id, rec.license);

    const text = readText(path.join(papersDir, `${stem}.md`));
    if (text && normalizeForQuote(text).includes(normalizeForQuote(p.result.quote))) {
      quoteChecked.add(p.id);
    }
    if (report) {
      context.set(p.id, {
        title: p.title,
        report: [
          report.summary,
          `Key result: ${report.keyResult?.claim ?? ''}`,
          `Method: ${report.method ?? ''}`,
          `Limitations: ${report.limitations ?? ''}`,
        ]
          .filter(Boolean)
          .join('\n\n')
          .slice(0, 9000),
      });
    }

    if (!p.figure || p.tier !== 'read' || !rec) continue;
    const fig = (rec.figures ?? []).find((f) => f.id === p.figure.id);
    const fromPdf = fig?.source === 'pdf' && rec.pdfPath && fs.existsSync(rec.pdfPath);
    if (!fig || (fig.images.length === 0 && !fromPdf)) continue;
    if (!figureReuseAllowed(rec.license)) {
      const href = fromPdf
        ? `${rec.links?.pdf ?? `https://arxiv.org/pdf/${p.id}`}#page=${fig.page}`
        : null;
      figures.set(p.id, new Map([[fig.id, { label: fig.label, linkOnly: true, href }]]));
      continue;
    }
    if (fromPdf) {
      const cropped = path.join(papersDir, 'figures', stem, `${fig.id.replace(/\W+/g, '-')}.png`);
      if (!fs.existsSync(cropped)) {
        const { cropFigure } = await import('../lib/figures/cropFigure.js');
        const crop = await cropFigure(fs.readFileSync(rec.pdfPath), fig.label);
        if (!crop) {
          log(`${p.id}: could not crop ${fig.label} from the PDF`);
          continue;
        }
        fs.mkdirSync(path.dirname(cropped), { recursive: true });
        fs.writeFileSync(cropped, crop.png);
      }
      rec.figureFiles = [
        ...(rec.figureFiles ?? []),
        { id: fig.id, label: fig.label, file: cropped },
      ];
    }
    // Reuse a file from enrich or from an earlier render before asking
    // arXiv again; renders are often repeated while a briefing is revised.
    let file = rec.figureFiles?.find((f) => f.id === fig.id)?.file;
    const cached = fromPdf
      ? file
      : path.join(
          papersDir,
          'figures',
          stem,
          `${fig.id}${path.extname(new URL(fig.images[0]).pathname) || '.png'}`
        );
    if (!file || !fs.existsSync(file)) file = fs.existsSync(cached) ? cached : null;
    if (!file && !fromPdf) {
      if (fetched > 0) await arxivSleep(spacing());
      fetched += 1;
      try {
        const res = await fetch(fig.images[0], {
          headers: arxivHeaders(),
          signal: AbortSignal.timeout(60_000),
        });
        if (res.ok) {
          fs.mkdirSync(path.dirname(cached), { recursive: true });
          file = cached;
          fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
        }
      } catch (err) {
        log(`${p.id}: could not fetch ${fig.id}: ${err.message}`);
      }
    }
    if (!file || !fs.existsSync(file)) continue;
    const bytes = fs.statSync(file).size;
    if (bytes > FIGURE_MAX_BYTES || bytes > budget) {
      log(`${p.id}: ${fig.id} skipped (${Math.round(bytes / 1024)} KB over the page budget)`);
      continue;
    }
    budget -= bytes;
    const mime = MIME_BY_EXT[path.extname(file).toLowerCase()] ?? 'image/png';
    const dataUri = `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
    figures.set(p.id, new Map([[fig.id, { label: fig.label, dataUri }]]));
  }

  const html = renderBriefingHtml(briefing, {
    meta,
    figures,
    licenses,
    quoteChecked,
    context,
    profileExcerpt: readText(path.join(stateDir, 'profile.md')).slice(0, 1500),
    standalone: flags.standalone === true,
    stats: {
      harvested: selection.stats?.harvested ?? candidates.counts?.kept,
      yes: selection.stats?.yes,
      maybe: selection.stats?.maybe,
      categories: config.categories ?? candidates.window?.selectedSubcategories ?? [],
      citationsChecked: validation?.stats?.citationsChecked,
      quotesChecked: quoteChecked.size,
      audit: auditSummary,
      model: flags.model ?? null,
    },
  });
  const out = flags.out ?? path.join(runDir, 'briefing.html');
  writeOut(out, html);
  const figureList = [...figures.values()].flatMap((m) => [...m.values()]);
  const linked = figureList.filter((f) => f.linkOnly).length;
  log(
    `${Math.round(Buffer.byteLength(html) / 1024)} KB, ${figureList.length - linked} figure(s) inlined, ${linked} linked`
  );
}

// --- record ----------------------------------------------------------------

const SEEN_WINDOW_DAYS = 90;

async function cmdRecord(flags) {
  const { advanceCovered, coverageWithoutBriefing } = await import('../lib/arxiv/coverage.js');
  const { shiftIsoDate } = await import('../lib/arxiv/window.js');
  const runDir = flags.run;
  if (!runDir) throw new Error('record: --run <run dir> is required');
  const stateDir = flags.state ?? path.resolve(runDir, '..', '..');
  const candidates = readJson(path.join(runDir, 'candidates.json'), null);
  const briefing = readJson(path.join(runDir, 'briefing.json'), null);
  const validation = readJson(path.join(runDir, 'validation.json'), null);
  if (!candidates) throw new Error('record: no candidates.json in the run directory');
  // Refuse before seen.json is written, so the papers can be fetched again.
  if (briefing && validation && !validation.ok) {
    throw new Error('record: refusing to archive a briefing that failed validation');
  }
  const runDate = briefing?.date ?? path.basename(runDir);

  // seen.json: earliest date wins; prune to the rolling window.
  const seenPath = path.join(stateDir, 'seen.json');
  const seen = readJson(seenPath, {});
  const { covered, earlier: judged } = briefing
    ? { covered: candidates.coverage?.through, earlier: candidates.papers }
    : coverageWithoutBriefing(candidates.papers, candidates.coverage);
  let added = 0;
  for (const p of judged) {
    if (!seen[p.id] || seen[p.id] > runDate) {
      if (!seen[p.id]) added += 1;
      seen[p.id] = runDate;
    }
  }
  // The next fetch continues from the newest announcement recorded here.
  advanceCovered(seen, covered);
  const cutoffDate = shiftIsoDate(runDate, -SEEN_WINDOW_DAYS);
  let pruned = 0;
  for (const [id, date] of Object.entries(seen)) {
    if (!id.startsWith('_') && date < cutoffDate) {
      delete seen[id];
      pruned += 1;
    }
  }
  fs.writeFileSync(seenPath, `${JSON.stringify(seen, null, 0)}\n`);

  let archived = null;
  if (briefing) {
    const dir = path.join(stateDir, 'briefings');
    fs.mkdirSync(dir, { recursive: true });
    archived = path.join(dir, `${runDate}.json`);
    fs.writeFileSync(archived, `${JSON.stringify(briefing, null, 2)}\n`);
  }

  // Heavy run files (harvest dump, chunks, PDFs, figures) are only needed
  // while the run is live; keep the small triage/selection/report records.
  if (flags['prune-run'] === true) {
    for (const rel of ['candidates.json', 'chunks', 'papers/figures']) {
      fs.rmSync(path.join(runDir, rel), { recursive: true, force: true });
    }
    for (const f of fs.existsSync(path.join(runDir, 'papers'))
      ? fs.readdirSync(path.join(runDir, 'papers'))
      : []) {
      if (f.endsWith('.pdf')) fs.rmSync(path.join(runDir, 'papers', f));
    }
  }

  const summary = {
    date: runDate,
    harvested: candidates.counts?.harvested ?? candidates.papers.length,
    duplicatesRemoved: candidates.counts?.duplicates ?? 0,
    seenAdded: added,
    seenPruned: pruned,
    seenSize: Object.keys(seen).length,
    archived,
  };
  writeOut(flags.out ?? path.join(runDir, 'record.json'), summary);
}

// --- ingest ----------------------------------------------------------------

async function cmdIngest(flags) {
  const { docsToEvents } = await import('../lib/briefing/v2/feedbackDocs.js');
  const stateDir = flags.state;
  if (!stateDir || !flags.docs)
    throw new Error('ingest: --docs <file> and --state <dir> are required');
  const raw = readJson(flags.docs, []);
  // Accept a bare array or an ArtifactData-style {documents|docs|items: [...]} page.
  const list = Array.isArray(raw) ? raw : (raw.documents ?? raw.docs ?? raw.items ?? []);
  const docs = list.map((d) => ({ id: d.id ?? d.doc_id ?? d.path, data: d.data ?? d.body ?? d }));
  const cursorPath = path.join(stateDir, 'feedback-cursor.json');
  const { events, cursor } = docsToEvents(docs, readJson(cursorPath, {}));
  if (events.length) {
    fs.appendFileSync(
      path.join(stateDir, 'feedback.jsonl'),
      events.map((e) => JSON.stringify(e)).join('\n') + '\n'
    );
  }
  fs.writeFileSync(cursorPath, `${JSON.stringify(cursor, null, 2)}\n`);
  const byType = {};
  for (const e of events) byType[e.type] = (byType[e.type] ?? 0) + 1;
  log(`${events.length} new event(s) from ${docs.length} document(s)`);
  writeOut(flags.out, { appended: events.length, byType });
}

// --- dispatch --------------------------------------------------------------

const HELP = `aparture <command> [flags]

Commands:
  fetch     Harvest arXiv for the configured categories, drop papers already
            seen, and write candidates JSON.
            --categories a,b,c | --config <config.json>
            --days N            newest announcements to include (default 1).
                                Every announcement since the last recorded
                                briefing is included as well, up to 30 days
            --latest-only       the newest announcement alone
            --semantics submitted-only|submitted-or-updated
            --seen <seen.json>  first-seen dates and the covered announcement
                                date; papers listed there are dropped
            --keep-duplicates   keep matches instead of dropping them
            --out <file>        output JSON (default stdout)
            --chunks N          also write N plain-text chunks for parallel triage
            --chunk-dir <dir>   where chunks go (default <out dir>/chunks)
  enrich    Fetch arXiv HTML for chosen papers: readable text (math as
            LaTeX, bibliography dropped), figures with captions, license.
            Falls back to saving the PDF when there is no HTML version.
            --in <candidates.json>  output of fetch
            --ids a,b,c | --ids-file <file>
            --out-dir <dir>     per-paper <id>.md + <id>.json (default enriched/)
            --figures N         also download the first N figure images per paper
                                (default 0; render fetches only chosen figures)
            --spacing-ms N      gap between arxiv.org requests (default 15 s,
                                per arxiv.org/robots.txt)
            --with-appendix     keep appendix text (dropped by default)
            --out <file>        summary JSON (default stdout)
  validate  Check a run's briefing.json: schema, every cited id resolves to
            today's harvest, quotes appear verbatim in the paper text,
            figures and proposal anchors exist. Exit code 1 on failure.
            --run <run dir>     (reads candidates, triage/, selection,
                                papers/, briefing.json)
            --state <dir>       state dir (default: two levels above --run)
            --out <file>        default <run>/validation.json
  render    Render briefing.json as a self-contained HTML page with the
            figures inlined and feedback controls.
            --run <run dir> [--state <dir>] [--out <file>]
            --model <name>      the writing model, named in the colophon
            --standalone        a full HTML document that opens directly
                                in a browser (default: the page body only)
  record    Add harvested ids (90-day window) and the covered announcement
            date to seen.json, and archive the briefing into
            <state>/briefings/. Refuses a failed validation. Without a
            briefing.json, the newest announcement's papers stay unseen.
            --run <run dir> [--state <dir>] [--prune-run]
  ingest    Turn the briefing page's feedback documents into events in
            <state>/feedback.jsonl (idempotent via feedback-cursor.json).
            --docs <file>       JSON array of {id, data} from the page's db
            --state <dir>
  notes     Read the editorial notes in <state>/learned.md, the way the app
            reads them. With --scope, print the block that follows the
            research profile in that scope's prompts (empty when none).
            --state <dir>
            --scope selection|writing|podcast
            --init              rewrite learned.md in the sectioned format
  figure    Crop a labelled figure out of a PDF, as the app does for a
            paper's key figure, and print its page and caption (the
            paper's own text). Prints {found: false} when no caption matches.
            --pdf <file>        the paper's PDF
            --label <label>     as the paper prints it, e.g. "Figure 3"
            --out <file.png>    where to write the image
  choose    Fetch the papers announced since the last run in the memory
            folder, grade every abstract by the agent skill's rules, rank the
            best, and choose the ones to read in full. It calls paid models
            with the keys in .env.local. After a stop, the same command goes
            on from there, on another day with --run. It prints the list to standard error and writes
            the result to <run dir>/choice.json.
            --run <run dir>     default runs/<today> in the reports folder
            --memory <dir>      default APARTURE_MEMORY_DIR or aparture-memory
            --latest            the newest announcement alone
            --limit N           stop before a call that could pass N US dollars
                                for the whole run (default 5)
            --now <time>        leave out what was announced after this time
  brief     A whole daily run: what choose does, then read the chosen papers in
            full, write and check the briefing, build its page, and save the run
            in the memory folder. It goes on from a finished choose, and after a
            stop. It prints where the page is to standard error.
            --run, --memory, --latest, --limit, --now   as for choose
            --spacing-ms N      gap between arxiv.org requests (default 15 s,
                                per arxiv.org/robots.txt)
  help      Show this message.
`;

const COMMANDS = {
  fetch: cmdFetch,
  enrich: cmdEnrich,
  validate: cmdValidate,
  render: cmdRender,
  record: cmdRecord,
  ingest: cmdIngest,
  figure: cmdFigure,
  notes: cmdNotes,
  choose: cmdChoose,
  brief: cmdBrief,
};

// --- choose ----------------------------------------------------------------

/** Runs `work` with the options that `choose` and `brief` share. */
async function runToday(command, flags, work) {
  const { getMemoryDir } = await import('../lib/memory/folder.js');
  const { LOG_FILE } = await import('../lib/daily/files.js');
  const { localDateStr } = await import('../lib/dates.js');
  const { getColdStoreDir } = await import('../lib/persistence/coldStore.js');
  // The keys and settings that the web app reads.
  if (fs.existsSync('.env.local')) process.loadEnvFile('.env.local');

  for (const name of ['run', 'memory']) {
    if (flags[name] === true) throw new Error(`${command}: --${name} needs a folder`);
  }
  // A flag without its value is `true`, which Number and Date would accept.
  const limit = flags.limit === true ? NaN : Number(flags.limit ?? 5);
  if (!(limit > 0)) throw new Error(`${command}: --limit is an amount in US dollars, such as 5`);
  const now = new Date(flags.now === true ? NaN : (flags.now ?? Date.now()));
  if (Number.isNaN(now.getTime())) {
    throw new Error(`${command}: --now is a time, such as 2026-12-22T12:00:00Z`);
  }
  const runDir = flags.run ?? path.join(getColdStoreDir('runs'), localDateStr(now));
  // The web app shows the last lines of a run, whoever started it.
  const note = (line) => {
    log(line);
    fs.appendFileSync(path.join(runDir, LOG_FILE), `${line}\n`);
  };
  let result;
  try {
    result = await work({
      memoryDir: flags.memory ?? getMemoryDir(),
      runDir,
      limit,
      latestOnly: Boolean(flags.latest),
      now,
      log: note,
    });
  } catch (err) {
    // The default folder changes with the day.
    if (fs.existsSync(path.join(runDir, 'papers')))
      log(`To go on with this run, add --run ${runDir}`);
    throw err;
  }
  if (!result) log('No new papers since the last run.');
  return result && { ...result, runDir };
}

async function cmdChoose(flags) {
  const { chooseToday } = await import('../lib/daily/run.js');
  const result = await runToday('choose', flags, chooseToday);
  if (!result) return;
  const { day, choice, grades, runDir } = result;
  const titles = new Map(day.papers.map((p) => [p.id, p.title]));
  const lines = choice.order.flatMap((id, i) => {
    const { fit, strength, reason } = grades.get(id);
    const mark = choice.read.includes(id) ? '*' : ' ';
    const scores = `${fit.toFixed(1)}  ${strength.toFixed(1)}`;
    return [
      `${mark} ${String(i + 1).padStart(2)}  ${id}  ${scores}  ${titles.get(id)}`,
      `      ${reason}`,
    ];
  });
  const text = [
    `${day.papers.length} papers. The best ${choice.order.length} follow, each with its Fit and ` +
      `Strength. A star marks the ${choice.read.length} to read in full.`,
    ...lines,
    ...choice.gaps,
    `Cost: $${choice.spent.toFixed(2)}. Files: ${runDir}`,
  ];
  console.error(text.join('\n'));
}

// --- brief -----------------------------------------------------------------

async function cmdBrief(flags) {
  const { briefToday } = await import('../lib/daily/brief.js');
  const spacing = pageSpacing(flags); // Without the flag, openArxivPages has its own.
  const result = await runToday('brief', flags, (options) => briefToday({ ...options, spacing }));
  if (!result) return;
  const { briefing, page, spent } = result;
  const text = [
    briefing.headline,
    ...briefing.gaps,
    `Cost: $${spent.toFixed(2)}. The briefing: ${page}`,
  ];
  console.error(text.join('\n'));
}

// --- notes -----------------------------------------------------------------

async function cmdNotes(flags) {
  if (!flags.state) throw new Error('notes: --state <dir> is required');
  const { NOTE_SCOPES, parseLearnedMarkdown, renderLearnedMarkdown, renderNotesBlock } =
    await import('../lib/profile/editorialNotes.js');
  const file = path.join(flags.state, 'learned.md');
  const notes = parseLearnedMarkdown(readText(file));
  if (flags.init) {
    // Rewrites learned.md in the sectioned format, keeping every note.
    fs.writeFileSync(file, renderLearnedMarkdown(notes));
    log(`learned.md: ${notes.length} note(s) in ${NOTE_SCOPES.length} sections`);
  }
  if (flags.scope) {
    if (!NOTE_SCOPES.includes(flags.scope)) {
      throw new Error(`notes: --scope must be one of ${NOTE_SCOPES.join(', ')}`);
    }
    // The same block the app appends after the research profile.
    process.stdout.write(`${renderNotesBlock(notes, flags.scope)}\n`);
    return;
  }
  writeOut(undefined, { notes: notes.map(({ scope, text }) => ({ scope, text })) });
}

// --- figure ----------------------------------------------------------------

async function cmdFigure(flags) {
  if (!flags.pdf || !flags.label || !flags.out) {
    throw new Error('figure: --pdf <file>, --label <label> and --out <file.png> are required');
  }
  const { cropFigure } = await import('../lib/figures/cropFigure.js');
  const crop = await cropFigure(fs.readFileSync(flags.pdf), String(flags.label));
  if (!crop) {
    log(`${flags.label}: no caption found in ${flags.pdf}`);
    writeOut(undefined, { found: false, label: flags.label });
    return;
  }
  fs.mkdirSync(path.dirname(path.resolve(flags.out)), { recursive: true });
  fs.writeFileSync(flags.out, crop.png);
  log(`${flags.label}: page ${crop.page}, ${crop.width}x${crop.height} -> ${flags.out}`);
  writeOut(undefined, {
    found: true,
    label: flags.label,
    page: crop.page,
    caption: crop.caption,
    width: crop.width,
    height: crop.height,
    file: flags.out,
  });
}

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (!command || command === 'help' || flags.help) {
    process.stdout.write(HELP);
    return;
  }
  const fn = COMMANDS[command];
  if (!fn) {
    process.stderr.write(`unknown command: ${command}\n\n${HELP}`);
    process.exit(2);
  }
  await fn(flags);
}

main().catch((err) => {
  log(`error: ${err.message}`);
  process.exit(1);
});
