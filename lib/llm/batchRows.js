// Reads a batch reply that should hold one row per paper, keyed by a 1-based
// paperIndex. A paper whose row is missing or malformed must not cost the other
// papers their rows, so the valid ones are kept and the rest are listed.

/**
 * @param {unknown} reply          `{[key]: rows}`, or the bare array of rows
 * @param {string} key
 * @param {number} expectedCount   papers sent
 * @param {(row: Object) => string[]} rowErrors  problems with one row's fields
 * @returns {{ rows: Object[], missing: number[], errors: string[] }}
 *   `missing` lists the paper indices without a valid row
 */
export function readBatchRows(reply, key, expectedCount, rowErrors) {
  const rows = Array.isArray(reply) ? reply : reply?.[key];
  const indices = Array.from({ length: expectedCount }, (_, i) => i + 1);
  const reject = (errors) => ({ rows: [], missing: indices, errors });
  if (!Array.isArray(rows)) return reject(['Response does not hold an array of rows']);

  // The index is the only link between a row and its paper. A reply that
  // numbers from 0, repeats a number, or skips a paper and closes the gap
  // would put scores on the wrong papers, so doubtful numbering rejects it all.
  const seen = new Set();
  const numbering = [];
  for (const row of rows) {
    const index = row?.paperIndex;
    if (!Number.isInteger(index) || index < 1 || index > expectedCount) {
      numbering.push(`paperIndex ${index} is not in the range [1..${expectedCount}]`);
    } else if (seen.has(index)) {
      numbering.push(`duplicate paperIndex ${index}`);
    }
    seen.add(index);
  }
  if (rows.length < expectedCount && !seen.has(expectedCount)) {
    numbering.push(`Expected ${expectedCount} rows, got ${rows.length}`);
  }
  if (numbering.length > 0) return reject(numbering);

  const errors = [];
  const valid = rows.filter((row) => {
    const problems = rowErrors(row);
    errors.push(...problems.map((problem) => `Paper ${row.paperIndex}: ${problem}`));
    return problems.length === 0;
  });
  const missing = indices.filter((i) => !valid.some((row) => row.paperIndex === i));
  errors.push(...missing.filter((i) => !seen.has(i)).map((i) => `Paper ${i}: no row`));
  return { rows: valid, missing, errors };
}

/**
 * Asks once more for a batch whose first reply misses papers, and adds the first
 * reply's valid rows for papers that the correction misses. They are paid for,
 * so a correction that fails must not cost them, unless the client that would
 * read them has disconnected (`signal`).
 *
 * @param {ReturnType<typeof readBatchRows>} first
 * @param {AbortSignal} signal
 * @param {(errors: string[]) => Promise<ReturnType<typeof readBatchRows>>} correct
 */
export async function correctBatchRows(first, signal, correct) {
  if (first.missing.length === 0) return first;
  let second;
  try {
    second = await correct(first.errors);
  } catch (err) {
    if (signal.aborted || first.rows.length === 0) throw err;
    console.warn(`Corrective call failed, keeping ${first.rows.length} valid rows:`, err);
    return first;
  }
  const missing = new Set(second.missing);
  return {
    ...second,
    rows: [...second.rows, ...first.rows.filter((r) => missing.has(r.paperIndex))],
  };
}
