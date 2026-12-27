// Deterministic 32-hex-char SHA-256 hashing for LLM request fixtures using canonical key order.

import crypto from 'node:crypto';

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}

export function hashInput(input) {
  const canonical = stableStringify(input);
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 32);
}
