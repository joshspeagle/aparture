// The invented example run in docs/example/, as the figures need it.

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const place = (file) => fileURLToPath(new URL(`../../../example/${file}`, import.meta.url));
const read = (file) => readFileSync(place(file), 'utf8');

export function readExample() {
  const { papers } = JSON.parse(read('run/papers/01.json'));
  const grades = new Map(JSON.parse(read('run/grades/01.json')).map(([id, ...rest]) => [id, rest]));
  const briefing = JSON.parse(read('run/briefing.json'));
  const explained = briefing.themes.flatMap((theme) => theme.papers.map((paper) => paper.id));
  return {
    briefing,
    papers: papers.map(({ id, title }) => {
      const [fit, strength, reason] = grades.get(id);
      return { id, title, fit, strength, reason, isRead: explained.includes(id) };
    }),
    reactions: read('memory/feedback.jsonl')
      .trim()
      .split('\n')
      .map((entry) => JSON.parse(entry)),
    runs: readdirSync(place('memory/runs')).sort(),
    day: JSON.parse(read('run/run.json')).run,
  };
}
