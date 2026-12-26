/**
 * Fill a prompt's `{{slot}}`s in one pass, so that text put into one slot is
 * never read for further slots. Unknown slots stay as they are. (The replacer is
 * a function because a string would expand the `$$` and `$&` in LaTeX.)
 */
export function renderTemplate(template, values) {
  return template.replace(/\{\{(\w+)\}\}/g, (slot, name) =>
    Object.hasOwn(values, name) ? String(values[name] ?? '') : slot
  );
}
