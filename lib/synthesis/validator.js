import { findUnknownIds, normalizeArxivId } from '../arxiv/ids.js';
import { PLACEHOLDER_PITCH } from './audit.js';
import { BriefingSchema } from './schema.js';

// Deterministic trust checks for a synthesized briefing. Three layers, all
// pure and free (no LLM call):
//
//   normalizeBriefing — CORRECTS what code already knows: "arXiv:" prefixes
//     and versions are removed from ids, each card's title, score and read
//     status come from the input paper (the model only copies them, and a
//     valid id carrying another paper's title renders as fact), and duplicate
//     cards / duplicate theme entries are dropped. Corrections are reported,
//     never failed.
//   validateBriefing  — REJECTS what code can't fix by itself: unknown ids
//     (cards, themes, and arXiv ids and DOIs in prose that no input paper's
//     text contains), input papers with no card (starred ones called out),
//     duplicate cards, and cards in no theme (which the view would never
//     render). Failures go to the LLM repair (lib/synthesis/repair.js).
//   salvageBriefing   — last resort when repair fails: strips what is
//     fabricated and fills what is missing with clearly-labelled, code-written
//     content, so a near-miss never costs the user the whole briefing.
//
// `input` is the list the briefing was synthesized from: paper objects
// ({arxivId, title, score, engagement, ...}, as sent to /api/synthesize) or
// bare arxivId strings (legacy callers; title/score/starred checks need the
// objects and are skipped for strings). `readerText` is what the reader wrote to
// the model (profile and notes); an ID in it may be cited too.

export const UNVERIFIED_ID_PLACEHOLDER = '[unverified arXiv ID removed]';
export const UNVERIFIED_DOI_PLACEHOLDER = '[unverified DOI removed]';

export const OTHER_PAPERS_THEME = Object.freeze({
  title: "Other papers in today's final round",
  argument:
    'The briefing model did not place these papers in a theme. Aparture lists them here so that no paper in today’s set is silently dropped.',
});

// Idempotent: accepts raw input papers ({engagement: {starred}}) or the
// already-flattened shape this returns ({starred}).
function toInputPapers(input) {
  return (Array.isArray(input) ? input : []).map((p) =>
    typeof p === 'string'
      ? { arxivId: p }
      : {
          arxivId: p?.arxivId ?? p?.id,
          title: p?.title,
          score: p?.score,
          starred: p?.starred === true || p?.engagement?.starred === true,
          dismissed: p?.dismissed === true || p?.engagement?.dismissed === true,
          abstract: p?.abstract,
          scoringJustification: p?.scoringJustification,
          fullReport: p?.fullReport,
          readStatus: p?.readStatus,
          comments: p?.comments ?? p?.engagement?.comments,
        }
  );
}

// Every prose field a reader sees, with a label for error messages.
function proseFields(briefing) {
  const fields = [['executiveSummary', briefing?.executiveSummary]];
  (briefing?.themes ?? []).forEach((t, i) => {
    fields.push([`themes[${i}].title`, t?.title]);
    fields.push([`themes[${i}].argument`, t?.argument]);
  });
  (briefing?.papers ?? []).forEach((p) => {
    fields.push([`papers[${p?.arxivId}].onelinePitch`, p?.onelinePitch]);
    fields.push([`papers[${p?.arxivId}].whyMatters`, p?.whyMatters]);
  });
  return fields.filter(([, text]) => typeof text === 'string' && text.length > 0);
}

// What prose may cite: today's papers, and any arXiv id or DOI in their text or
// in the reader's.
// Bare id lists carry no text to look a DOI up in, so it stays unchecked.
function citable(papers, readerText) {
  const text = papers
    .flatMap((p) => [
      p.title,
      p.abstract,
      p.scoringJustification,
      p.fullReport,
      ...(p.comments ?? []),
    ])
    .filter(Boolean)
    .join('\n');
  return [
    new Set(papers.map((p) => normalizeArxivId(p.arxivId))),
    text ? `${text}\n${readerText}` : null,
  ];
}

const collapseWhitespace = (s) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();

// Run zod schema validation first; if that passes, run the citation,
// coverage and prose-id checks. Returns exactly { ok, errors }.
export function validateBriefing(briefing, input, readerText = '') {
  const schemaResult = BriefingSchema.safeParse(briefing);
  if (!schemaResult.success) {
    return {
      ok: false,
      errors: schemaResult.error.issues.map((i) => `schema: ${i.path.join('.')} ${i.message}`),
    };
  }
  const papers = toInputPapers(input);
  const ids = papers.map((p) => p.arxivId);
  const errors = [
    ...validateCitations(schemaResult.data, ids).errors,
    ...validateCoverage(schemaResult.data, papers).errors,
    ...validateProseIds(schemaResult.data, papers, readerText).errors,
  ];
  return { ok: errors.length === 0, errors };
}

export function validateCitations(briefing, inputPaperIds) {
  const errors = [];
  const allowed = new Set(inputPaperIds);

  // PaperCard.arxivId
  for (const paper of briefing.papers ?? []) {
    if (!allowed.has(paper.arxivId)) {
      errors.push(`paperCard references unknown arxivId "${paper.arxivId}" (not in input list)`);
    }
  }

  // ThemeSection.paperIds
  for (const theme of briefing.themes ?? []) {
    for (const id of theme.paperIds ?? []) {
      if (!allowed.has(id)) {
        errors.push(`theme "${theme.title ?? '(untitled)'}" references unknown arxivId "${id}"`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

// Every input paper gets exactly one card (dismissed papers may be omitted —
// the synthesis prompt lets the model leave them out), starred papers are
// always featured, and every card sits in at least one theme. Unknown ids are
// validateCitations' job and are not double-reported here.
export function validateCoverage(briefing, input) {
  const papers = toInputPapers(input);
  const allowed = new Set(papers.map((p) => p.arxivId));
  const errors = [];

  const cardCounts = new Map();
  for (const card of briefing.papers ?? []) {
    cardCounts.set(card.arxivId, (cardCounts.get(card.arxivId) ?? 0) + 1);
  }
  for (const [id, count] of cardCounts) {
    if (count > 1 && allowed.has(id)) {
      errors.push(`paper "${id}" has ${count} cards in papers (expected exactly one)`);
    }
  }

  const reportedMissing = new Set();
  for (const p of papers) {
    if (cardCounts.has(p.arxivId)) continue;
    if (p.starred) {
      errors.push(
        `starred paper "${p.arxivId}" has no card in papers (every starred paper must be featured)`
      );
      reportedMissing.add(p.arxivId);
    } else if (!p.dismissed) {
      errors.push(
        `input paper "${p.arxivId}" has no card in papers (every final-round paper needs exactly one)`
      );
      reportedMissing.add(p.arxivId);
    }
  }

  const themed = new Set();
  for (const theme of briefing.themes ?? []) {
    for (const id of theme.paperIds ?? []) {
      themed.add(id);
      // A theme entry with no card renders nothing. Missing cards are
      // already reported above; this catches the dismissed-and-omitted case.
      if (allowed.has(id) && !cardCounts.has(id) && !reportedMissing.has(id)) {
        errors.push(`theme "${theme.title ?? '(untitled)'}" lists "${id}", which has no card`);
      }
    }
  }
  for (const id of cardCounts.keys()) {
    if (allowed.has(id) && !themed.has(id)) {
      errors.push(`paper "${id}" is not in any theme (its card would never be shown)`);
    }
  }

  return { ok: errors.length === 0, errors };
}

// Any arXiv id in reader-visible prose must be one of today's papers or in
// their text — the prompt asks for "make it [arxivId]", and nothing else
// checked that the id it got was real. A DOI must be in the papers' text.
export function validateProseIds(briefing, input, readerText = '') {
  const sources = citable(toInputPapers(input), readerText);
  const errors = new Set();
  for (const [field, text] of proseFields(briefing)) {
    for (const { kind, id } of findUnknownIds(text, ...sources)) {
      errors.add(
        kind === 'doi'
          ? `${field} cites DOI "${id}", which is not in the text of today's papers`
          : `${field} mentions arXiv id "${id}", which is not in today's input`
      );
    }
  }
  return { ok: errors.size === 0, errors: [...errors] };
}

// Deterministic corrections, applied before validation. Never fails; returns
// a new briefing (the input is not mutated) plus a list of what changed.
export function normalizeBriefing(briefing, input) {
  if (!briefing || typeof briefing !== 'object' || Array.isArray(briefing)) {
    return { briefing, corrections: [] };
  }
  const known = toInputPapers(input).filter((p) => p.arxivId);
  const byId = new Map(known.map((p) => [p.arxivId, p]));
  // "arXiv:2612.00001v2" names the input paper "2612.00001".
  const byBareId = new Map(known.map((p) => [normalizeArxivId(p.arxivId), p.arxivId]));
  const toInputId = (id) =>
    typeof id !== 'string' || byId.has(id) ? id : (byBareId.get(normalizeArxivId(id)) ?? id);
  const corrections = [];
  const out = { ...briefing };

  if (Array.isArray(briefing.papers)) {
    const seen = new Set();
    out.papers = [];
    for (const written of briefing.papers) {
      if (!written || typeof written !== 'object' || typeof written.arxivId !== 'string') {
        out.papers.push(written); // malformed: leave it for the schema check
        continue;
      }
      const card = { ...written, arxivId: toInputId(written.arxivId) };
      if (card.arxivId !== written.arxivId) {
        corrections.push(`card id "${written.arxivId}" replaced with "${card.arxivId}"`);
      }
      if (seen.has(card.arxivId)) {
        corrections.push(`dropped a duplicate card for "${card.arxivId}"`);
        continue;
      }
      seen.add(card.arxivId);
      const source = byId.get(card.arxivId);
      let next = card;
      if (typeof source?.title === 'string' && source.title.trim()) {
        if (collapseWhitespace(card.title) !== collapseWhitespace(source.title)) {
          corrections.push(
            `card "${card.arxivId}": title "${card.title ?? ''}" replaced with the paper's title "${collapseWhitespace(source.title)}"`
          );
        }
        if (card.title !== source.title) next = { ...next, title: source.title };
      }
      if (typeof source?.score === 'number' && Number.isFinite(source.score)) {
        if (card.score !== source.score) {
          corrections.push(
            `card "${card.arxivId}": score ${card.score} replaced with the pipeline score ${source.score}`
          );
          next = { ...next, score: source.score };
        }
      }
      if (source?.readStatus) next = { ...next, readStatus: source.readStatus };
      out.papers.push(next);
    }
  }

  if (Array.isArray(briefing.themes)) {
    out.themes = briefing.themes.map((theme) => {
      if (!theme || typeof theme !== 'object' || !Array.isArray(theme.paperIds)) return theme;
      const unique = [...new Set(theme.paperIds.map(toInputId))];
      if (unique.length !== theme.paperIds.length) {
        corrections.push(`theme "${theme.title ?? '(untitled)'}": dropped duplicate paper ids`);
      }
      return { ...theme, paperIds: unique };
    });
  }

  return { briefing: out, corrections };
}

// Last-resort deterministic repair for a SCHEMA-VALID briefing that still
// fails validation after the LLM repair: strip what is fabricated, fill what
// is missing with labelled code-written content. Returns the new briefing, a
// list of the actions taken (empty when nothing needed doing), and how many
// cards had to be written in code.
export function salvageBriefing(briefing, input, readerText = '') {
  const papers = toInputPapers(input);
  const byId = new Map(papers.map((p) => [p.arxivId, p]));
  const actions = [];

  // 1. Cards: drop unknown ids (fabricated), then add a labelled card for
  //    every non-dismissed input paper the model left out.
  const cards = [];
  for (const card of briefing.papers ?? []) {
    if (!byId.has(card.arxivId)) {
      actions.push(`removed the card for unknown arxivId "${card.arxivId}"`);
      continue;
    }
    cards.push(card);
  }
  const carded = new Set(cards.map((c) => c.arxivId));
  let placeholders = 0;
  for (const p of papers) {
    if (carded.has(p.arxivId) || p.dismissed) continue;
    if (typeof p.title !== 'string' || !p.title.trim()) continue; // nothing to show
    cards.push({
      arxivId: p.arxivId,
      title: p.title,
      score: typeof p.score === 'number' && p.score >= 0 && p.score <= 10 ? p.score : 0,
      onelinePitch: PLACEHOLDER_PITCH,
      whyMatters:
        'This paper was in today’s final round, but the briefing model did not write a card for it, so Aparture added this one instead of dropping it. ' +
        (p.readStatus === 'abstract only'
          ? 'Its PDF was not read, so it has no full report.'
          : 'Open the full report for the pipeline’s analysis.'),
      ...(p.readStatus ? { readStatus: p.readStatus } : {}),
    });
    carded.add(p.arxivId);
    placeholders += 1;
    actions.push(`added a placeholder card for "${p.arxivId}"${p.starred ? ' (starred)' : ''}`);
  }

  // 2. Themes: keep only ids that have a card; drop themes left empty.
  const themes = [];
  for (const theme of briefing.themes ?? []) {
    const kept = theme.paperIds.filter((id) => carded.has(id));
    if (kept.length !== theme.paperIds.length) {
      actions.push(`theme "${theme.title}": removed ids without a card`);
    }
    if (kept.length === 0) {
      actions.push(`removed theme "${theme.title}" (no papers left)`);
      continue;
    }
    themes.push(kept.length === theme.paperIds.length ? theme : { ...theme, paperIds: kept });
  }

  // 3. Orphans: every card must be reachable from a theme.
  const themed = new Set(themes.flatMap((t) => t.paperIds));
  const orphans = cards.map((c) => c.arxivId).filter((id) => !themed.has(id));
  if (orphans.length > 0) {
    themes.push({ ...OTHER_PAPERS_THEME, paperIds: orphans });
    actions.push(`grouped ${orphans.length} unthemed paper(s) under "${OTHER_PAPERS_THEME.title}"`);
  }

  // 4. Prose: neutralize ids that no source backs up.
  const sources = citable(papers, readerText);
  const scrub = (text, field) => {
    if (typeof text !== 'string') return text;
    let out = '';
    let end = 0;
    for (const cited of findUnknownIds(text, ...sources)) {
      const isDoi = cited.kind === 'doi';
      actions.push(`${field}: removed unknown ${isDoi ? 'DOI' : 'arXiv id'} "${cited.id}"`);
      out += text.slice(end, cited.start);
      out += isDoi ? UNVERIFIED_DOI_PLACEHOLDER : UNVERIFIED_ID_PLACEHOLDER;
      end = cited.end;
    }
    return out + text.slice(end);
  };

  return {
    briefing: {
      ...briefing,
      executiveSummary: scrub(briefing.executiveSummary, 'executiveSummary'),
      themes: themes.map((t, i) => ({
        ...t,
        title: scrub(t.title, `themes[${i}].title`),
        argument: scrub(t.argument, `themes[${i}].argument`),
      })),
      papers: cards.map((c) => ({
        ...c,
        onelinePitch: scrub(c.onelinePitch, `papers[${c.arxivId}].onelinePitch`),
        whyMatters: scrub(c.whyMatters, `papers[${c.arxivId}].whyMatters`),
      })),
    },
    actions,
    placeholders,
  };
}

// Exposed for the repair prompt: which inputs need a brand-new card.
export function missingInputPapers(briefing, input) {
  const carded = new Set((briefing?.papers ?? []).map((c) => c?.arxivId));
  return toInputPapers(input).filter((p) => !carded.has(p.arxivId) && !p.dismissed);
}

export { toInputPapers };
