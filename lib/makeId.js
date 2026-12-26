/** A unique ID. crypto.randomUUID is missing on pages served over plain HTTP. */
export function makeId() {
  return (
    globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
  );
}
