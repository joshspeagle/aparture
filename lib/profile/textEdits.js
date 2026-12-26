// Edits to a profile or notes text: {type: 'replace'|'insert'|'delete',
// anchor, content}. The anchor names the place, so an edit can only be applied
// when its anchor occurs exactly once.

/**
 * @returns {{start: number, end: number, content: string} | {problem: 'missing'|'repeated'}}
 *   the range of `text` that the edit replaces with `content`
 */
export function locateEdit(text, { type, anchor, content }) {
  const at = text.indexOf(anchor);
  if (at === -1) return { problem: 'missing' };
  if (text.includes(anchor, at + 1)) return { problem: 'repeated' };
  const end = at + anchor.length;
  return {
    start: type === 'insert' ? end : at,
    end,
    content: type === 'delete' ? '' : (content ?? ''),
  };
}

/**
 * Applies edits that do not overlap. Every anchor is looked up in the original
 * text, so an edit never lands in text that another one added. Edits that
 * cannot be located are left out.
 */
export function applyEdits(text, edits) {
  const located = edits
    .map((edit) => locateEdit(text, edit))
    .filter((range) => !range.problem)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  let result = '';
  let from = 0;
  for (const { start, end, content } of located) {
    if (start < from) continue;
    result += text.slice(from, start) + content;
    from = end;
  }
  return result + text.slice(from);
}
