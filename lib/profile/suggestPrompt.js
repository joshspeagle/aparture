import { renderTemplate } from '../llm/renderTemplate.js';
import { runKey } from '../analyzer/runInfo.js';
import { renderNotesForSuggest } from './editorialNotes.js';
import { locateEdit } from './textEdits.js';

/**
 * Renders the suggest-profile prompt template with profile + feedback substitution.
 *
 * @param {string} template
 * @param {{profile: string, events: Array<object>, briefings?: object, guidance?: string}} inputs
 * @returns {string}
 */
export function renderSuggestPrompt(template, { profile, notes, events, briefings, guidance }) {
  const body = renderTemplate(template, {
    profile,
    notes: renderNotesForSuggest(notes ?? []),
    feedback: renderFeedbackSection(events ?? [], briefings ?? {}),
  });
  return prependGuidance(body, guidance);
}

function prependGuidance(body, guidance) {
  const g = (guidance ?? '').trim();
  if (!g) return body;
  const guidanceBlock = [
    'USER GUIDANCE FOR THIS CALL:',
    `"${g}"`,
    '',
    'Treat the guidance above as the strongest signal you receive in this call. If it',
    'conflicts with the pattern suggested by raw feedback events below, follow the',
    'guidance. If the guidance is vague, use the feedback events to ground concrete',
    'edits that move the profile in the direction the guidance describes.',
    '',
  ].join('\n');
  return `${guidanceBlock}\n${body}`;
}

// Each feedback event carries a short handle in the prompt, from its position
// in `events`. A change lists the handles it rests on in `evidence`. Items
// without an id, such as rejected suggestions, are not feedback events.
const handleOf = (event, index) => (event.id ? `f${index + 1}` : null);

/** The ids of the events that a change's `evidence` names. Unknown handles are ignored. */
export function citedEventIds(evidence, events) {
  const cited = new Set((evidence ?? []).flatMap((ref) => ref.match(/f\d+/g) ?? []));
  return events.filter((e, i) => cited.has(handleOf(e, i))).map((e) => e.id);
}

/**
 * Pairs paper-comment events with filter-override events on the same paper and run.
 *
 * Rules:
 * - Multiple comments + one override on same key: include ALL comments chronologically.
 * - Multiple overrides on same key: most recent is canonical; earlier ones go to standaloneOverrides.
 * - Different runs do NOT pair.
 *
 * @param {Array<object>} events
 * @returns {{ pairedOverrides: Array<{override: object, comments: Array<object>}>, standaloneComments: Array<object>, standaloneOverrides: Array<object> }}
 */
export function pairCommentsWithOverrides(events) {
  const comments = events.filter((e) => e.type === 'paper-comment');
  const overrides = events.filter((e) => e.type === 'filter-override');

  const commentsByKey = new Map();
  for (const c of comments) {
    const key = `${c.arxivId}|${runKey(c)}`;
    if (!commentsByKey.has(key)) commentsByKey.set(key, []);
    commentsByKey.get(key).push(c);
  }
  for (const [, list] of commentsByKey) {
    list.sort((a, b) => a.timestamp - b.timestamp);
  }

  const overridesByKey = new Map();
  for (const o of overrides) {
    const key = `${o.arxivId}|${runKey(o)}`;
    if (!overridesByKey.has(key)) overridesByKey.set(key, []);
    overridesByKey.get(key).push(o);
  }

  const pairedOverrides = [];
  const standaloneOverrides = [];

  for (const [key, list] of overridesByKey) {
    list.sort((a, b) => a.timestamp - b.timestamp);
    const canonical = list[list.length - 1];
    const earlier = list.slice(0, -1);
    standaloneOverrides.push(...earlier);

    const matchingComments = commentsByKey.get(key);
    if (matchingComments && matchingComments.length > 0) {
      pairedOverrides.push({ override: canonical, comments: matchingComments });
      commentsByKey.delete(key);
    } else {
      standaloneOverrides.push(canonical);
    }
  }

  const standaloneComments = [];
  for (const [, list] of commentsByKey) {
    standaloneComments.push(...list);
  }

  return { pairedOverrides, standaloneComments, standaloneOverrides };
}

function renderFeedbackSection(events, briefings) {
  const stars = events.filter((e) => e.type === 'star');
  const dismisses = events.filter((e) => e.type === 'dismiss');
  const allGeneral = events.filter((e) => e.type === 'general-comment');
  const generalComments = allGeneral.filter((e) => e.origin !== 'pre-briefing');
  const dayInstructions = allGeneral.filter((e) => e.origin === 'pre-briefing');
  const scopedFeedback = events.filter((e) => e.type === 'scoped-feedback');
  const bucketEvents = scopedFeedback.filter((e) => e.scope.kind === 'bucket');
  const scoreReviewEvents = scopedFeedback.filter((e) => e.scope.kind === 'score-review');
  const runEvents = scopedFeedback.filter((e) => e.scope.kind === 'run');

  const { pairedOverrides, standaloneComments, standaloneOverrides } =
    pairCommentsWithOverrides(events);

  const tags = new Map(events.map((e, i) => [e, handleOf(e, i) ? `[${handleOf(e, i)}] ` : '']));
  const tag = (e) => tags.get(e);
  const sections = [];

  if (stars.length > 0) {
    sections.push(`STARS (${stars.length}):`);
    for (const e of stars) {
      sections.push(formatPaperEvent(e, tag(e)));
    }
  }

  if (dismisses.length > 0) {
    sections.push(`DISMISSES (${dismisses.length}):`);
    for (const e of dismisses) {
      sections.push(formatPaperEvent(e, tag(e)));
    }
  }

  if (standaloneComments.length > 0) {
    sections.push(`PER-PAPER COMMENTS (${standaloneComments.length}):`);
    for (const e of [...standaloneComments].sort((a, b) => a.timestamp - b.timestamp)) {
      sections.push(formatPaperEvent(e, tag(e)));
      if (e.text) sections.push(`  Comment: "${e.text}"`);
    }
  }

  if (generalComments.length > 0) {
    sections.push(`GENERAL COMMENTS (${generalComments.length}):`);
    for (const e of generalComments) {
      sections.push(`- ${tag(e)}[${e.briefingDate}] "${e.text}"`);
      const briefing = e.briefingId ? briefings?.[e.briefingId] : null;
      if (briefing) {
        sections.push(...renderBriefingContext(briefing));
      }
    }
  }

  if (dayInstructions.length > 0) {
    sections.push(
      `INSTRUCTIONS FOR ONE DAY'S BRIEFING (${dayInstructions.length}). ` +
        'The reader wrote each of these for that day alone. Propose a writing note only when ' +
        'several days ask for the same thing:'
    );
    for (const e of dayInstructions) {
      sections.push(`- ${tag(e)}[${e.briefingDate}] "${e.text}"`);
    }
  }

  // Answers to the editor's questions at the end of a briefing: the reader
  // settling an ambiguity the day's papers exposed, in their own choice of
  // words from the offered options. The most direct preference signal here.
  const answers = events.filter((e) => e.type === 'answer');
  if (answers.length > 0) {
    sections.push(`ANSWERS TO THE EDITOR'S QUESTIONS (${answers.length}):`);
    for (const e of [...answers].sort((a, b) => a.timestamp - b.timestamp)) {
      const about = e.evidence?.length ? ` (asked about ${e.evidence.join(', ')})` : '';
      sections.push(`- ${tag(e)}[${e.briefingDate}] "${e.question}" → "${e.answer}"${about}`);
    }
  }

  const totalOverrides = standaloneOverrides.length + pairedOverrides.length;
  if (totalOverrides > 0) {
    sections.push(`FILTER OVERRIDES (${totalOverrides}, with rationale where given):`);
    const lines = (o, suffix = '') => {
      const title = o.paperTitle ? ` "${o.paperTitle}"` : '';
      return [
        `- ${tag(o)}${o.arxivId}${title} — overrode ${o.originalVerdict} → ${o.newVerdict}${suffix}`,
        ...(o.summary ? [`  Filter summary: ${o.summary}`] : []),
        ...(o.justification ? [`  Filter justification: ${o.justification}`] : []),
      ];
    };
    for (const o of standaloneOverrides.sort((a, b) => a.timestamp - b.timestamp)) {
      sections.push(...lines(o));
    }
    for (const { override, comments } of pairedOverrides) {
      sections.push(...lines(override, ', with comments:'));
      for (const c of comments) sections.push(`  - ${tag(c)}"${c.text}"`);
    }
  }

  if (bucketEvents.length > 0) {
    sections.push(
      `BUCKET-LEVEL OBSERVATIONS (${bucketEvents.length}):\n` +
        bucketEvents
          .sort((a, b) => a.timestamp - b.timestamp)
          .map((e) => `- ${tag(e)}[${e.briefingDate}] ${e.scope.bucket} bucket: "${e.text}"`)
          .join('\n')
    );
  }

  if (scoreReviewEvents.length > 0) {
    sections.push(
      `SCORE-REVIEW NOTES (${scoreReviewEvents.length}):\n` +
        scoreReviewEvents
          .sort((a, b) => a.timestamp - b.timestamp)
          .map((e) => `- ${tag(e)}[${e.briefingDate}] "${e.text}"`)
          .join('\n')
    );
  }

  if (runEvents.length > 0) {
    sections.push(
      `RUN-LEVEL OBSERVATIONS (${runEvents.length}):\n` +
        runEvents
          .sort((a, b) => a.timestamp - b.timestamp)
          .map((e) => `- ${tag(e)}[${e.briefingDate}] "${e.text}"`)
          .join('\n')
    );
  }

  // Changes the user turned down in earlier Suggest rounds (SuggestDialog
  // appends them as 'rejected-suggestion' items, newest first). Last, so
  // the model reads them right before proposing.
  const rejectedSuggestions = events.filter((e) => e.type === 'rejected-suggestion');
  if (rejectedSuggestions.length > 0) {
    sections.push(
      `PREVIOUSLY REJECTED SUGGESTIONS (${rejectedSuggestions.length}, newest first). ` +
        'The user declined these edits in earlier rounds. Do not propose them, or an ' +
        'equivalent edit, again unless the feedback above gives a new reason:\n' +
        rejectedSuggestions.map(formatRejectedSuggestion).join('\n')
    );
  }

  return sections.join('\n');
}

function formatRejectedSuggestion(item) {
  const date =
    Number.isFinite(item.rejectedAt) && item.rejectedAt > 0
      ? `[${new Date(item.rejectedAt).toISOString().slice(0, 10)}] `
      : '';
  const why = item.rationale ? ` (its rationale was: "${item.rationale}")` : '';
  if (item.note?.action) {
    const { action, scope, text } = item.note;
    const what = action === 'add' ? `add a ${scope ?? ''} note` : `${action} a note`;
    return `- ${date}${what}${text ? `: "${text}"` : ''}${why}`;
  }
  const { type, anchor = '', content = '' } = item.edit ?? {};
  let edit;
  if (type === 'insert') edit = `insert after "${anchor}": "${content}"`;
  else if (type === 'delete') edit = `delete "${anchor}"`;
  else edit = `replace "${anchor}" with "${content}"`;
  return `- ${date}${edit}${why}`;
}

function renderBriefingContext(briefing) {
  const lines = ['  ┆ Briefing this comment was written against:'];
  if (briefing.executiveSummary) {
    lines.push('  ┆   Executive summary:');
    for (const para of briefing.executiveSummary.split(/\n+/).filter(Boolean)) {
      lines.push(`  ┆     ${para.trim()}`);
    }
  }
  if (Array.isArray(briefing.themes) && briefing.themes.length > 0) {
    lines.push('  ┆   Themes:');
    for (const theme of briefing.themes) {
      if (theme.title) lines.push(`  ┆     - ${theme.title}`);
      if (theme.argument) lines.push(`  ┆       ${theme.argument}`);
    }
  }
  if (Array.isArray(briefing.papers) && briefing.papers.length > 0) {
    lines.push('  ┆   Papers in this briefing:');
    for (const p of briefing.papers) {
      const title = p.title ? ` "${p.title}"` : '';
      const pitch = p.onelinePitch ? ` — ${p.onelinePitch}` : '';
      lines.push(`  ┆     - ${p.arxivId}${title}${pitch}`);
    }
  }
  return lines;
}

function formatPaperEvent(e, tag) {
  const scoreStr = e.score !== undefined ? ` [score ${e.score}, briefing ${e.briefingDate}]` : '';
  const title = e.paperTitle ? ` "${e.paperTitle}"` : '';
  const summary = e.quickSummary ? `\n  Summary: ${e.quickSummary}` : '';
  return `- ${tag}${e.arxivId}${title}${scoreStr}${summary}`;
}

/**
 * Validates that every anchor occurs exactly once in the base text and that
 * no two edits overlap.
 *
 * @param {Array<{id: string, edit: {type: 'replace'|'insert'|'delete', anchor: string, content?: string}}>} changes
 * @param {string} baseText
 * @returns {{ok: true} | {ok: false, overlappingIds?: string[], missingAnchors?: string[], repeatedAnchors?: string[]}}
 */
export function validateNonOverlappingChanges(changes, baseText) {
  const ranges = changes.map(({ id, edit }) => ({ id, ...locateEdit(baseText, edit) }));
  const idsWith = (problem) => ranges.filter((r) => r.problem === problem).map((r) => r.id);
  const missingAnchors = idsWith('missing');
  const repeatedAnchors = idsWith('repeated');
  if (missingAnchors.length > 0 || repeatedAnchors.length > 0) {
    return {
      ok: false,
      ...(missingAnchors.length > 0 ? { missingAnchors } : {}),
      ...(repeatedAnchors.length > 0 ? { repeatedAnchors } : {}),
    };
  }

  ranges.sort((a, b) => a.start - b.start);
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i].start < ranges[i - 1].end) {
      return { ok: false, overlappingIds: [ranges[i - 1].id, ranges[i].id] };
    }
  }
  return { ok: true };
}
