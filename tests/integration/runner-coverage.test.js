// The headless runner: fetch continues from the announcement that the last
// recorded briefing covered. arXiv is replaced by a preloaded fetch.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');

// Six papers a day in cs.LG, answered by OAI date range.
const FAKE_ARXIV = `
const days = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22'];
const record = (day, i) => \`<record><header><datestamp>\${day}</datestamp></header><metadata><arXivRaw>
  <id>\${day}.\${i}</id><version version="v1"><date>\${new Date(Date.parse(day) - 864e5).toUTCString()}</date></version>
  <title>T</title><authors>A</authors><categories>cs.LG</categories><abstract>a</abstract></arXivRaw></metadata></record>\`;
globalThis.fetch = async (url) => {
  const query = new URL(url).searchParams;
  console.error('REQUEST ' + query.get('from') + ' ' + query.get('until'));
  const from = query.get('from');
  const until = query.get('until') ?? '9999';
  const hits = days.filter((d) => d >= from && d <= until);
  return new Response('<OAI-PMH><ListRecords>' +
    hits.flatMap((d) => [1, 2, 3, 4, 5, 6].map((i) => record(d, i))).join('') +
    '</ListRecords></OAI-PMH>');
};`;

let state;
beforeEach(() => {
  state = fs.mkdtempSync(path.join(os.tmpdir(), 'aparture-state-'));
  fs.writeFileSync(path.join(state, 'arxiv.mjs'), FAKE_ARXIV);
});
afterEach(() => fs.rmSync(state, { recursive: true, force: true }));

const seen = () => JSON.parse(fs.readFileSync(path.join(state, 'seen.json'), 'utf8'));

function runner(...args) {
  return spawnSync(
    process.execPath,
    ['--import', path.join(state, 'arxiv.mjs'), 'bin/aparture.mjs', ...args],
    { cwd: ROOT, encoding: 'utf8' }
  );
}

function fetchOn(day, ...flags) {
  const run = path.join(state, 'runs', day);
  const out = path.join(run, 'candidates.json');
  const { stderr } = runner(
    ...['fetch', '--categories', 'cs.LG', '--now', `${day}T12:00:00Z`],
    ...['--seen', path.join(state, 'seen.json'), '--out', out, ...flags]
  );
  return { run, stderr, ...JSON.parse(fs.readFileSync(out, 'utf8')) };
}

const writeSeen = (index) => fs.writeFileSync(path.join(state, 'seen.json'), JSON.stringify(index));

function brief(run) {
  const date = path.basename(run);
  fs.writeFileSync(path.join(run, 'briefing.json'), JSON.stringify({ date, papers: [] }));
}

const announced = ({ papers }) => [...new Set(papers.map((p) => p.announced))];

describe('runner announcement coverage', () => {
  it('records the covered date of a run without a briefing', () => {
    const { run } = fetchOn('2026-12-22', '--latest-only');
    runner('record', '--run', run, '--state', state);
    expect(seen()._coveredThrough).toBe('2026-12-22');
  });

  it('keeps the newest announcement unseen after a run without a briefing', () => {
    writeSeen({ _coveredThrough: '2026-12-18' });
    const { run } = fetchOn('2026-12-22');
    runner('record', '--run', run, '--state', state);
    expect(seen()).toMatchObject({ _coveredThrough: '2026-12-22', '2026-12-21.1': '2026-12-22' });
    expect(Object.keys(seen()).filter((id) => id.startsWith('2026-12-22'))).toEqual([]);
    // The next run screens the newest announcement alone once more.
    expect(announced(fetchOn('2026-12-22'))).toEqual(['2026-12-22']);
  });

  it('marks every paper as seen after a run with a briefing', () => {
    const { run } = fetchOn('2026-12-22');
    brief(run);
    runner('record', '--run', run, '--state', state);
    expect(seen()['2026-12-22.1']).toBe('2026-12-22');
  });

  it('records the covered date and continues from it', () => {
    const first = fetchOn('2026-12-22', '--latest-only');
    expect(announced(first)).toEqual(['2026-12-22']);
    brief(first.run);
    runner('record', '--run', first.run, '--state', state);
    expect(seen()._coveredThrough).toBe('2026-12-22');

    writeSeen({ _coveredThrough: '2026-12-16' });
    const later = fetchOn('2026-12-22');
    expect(later.stderr).toContain('REQUEST 2026-12-16 null');
    expect(later.stderr).toContain('since 2026-12-16 (about 4 announcements)');
    expect(announced(later).sort()).toEqual([
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-21',
      '2026-12-22',
    ]);
  });

  it('fetches the newest announcement alone on request', () => {
    writeSeen({ _coveredThrough: '2026-12-15' });
    expect(announced(fetchOn('2026-12-22', '--latest-only'))).toEqual(['2026-12-22']);
  });

  it('never moves the covered date back', () => {
    writeSeen({ _coveredThrough: '2026-12-21' });
    const later = fetchOn('2026-12-22');
    writeSeen({ _coveredThrough: '2026-12-23' });
    runner('record', '--run', later.run, '--state', state);
    expect(seen()._coveredThrough).toBe('2026-12-23');
  });

  it('repeats only the newest announcement for --keep-duplicates', () => {
    writeSeen({
      _coveredThrough: '2026-12-21',
      '2026-12-21.1': '2026-12-21',
      '2026-12-22.1': '2026-12-22',
    });
    const ids = fetchOn('2026-12-22', '--keep-duplicates').papers.map((p) => p.id);
    expect(ids).toContain('2026-12-22.1');
    expect(ids).toContain('2026-12-21.2');
    expect(ids).not.toContain('2026-12-21.1');
  });

  it('replaces the chunk files of an earlier fetch', () => {
    const { run } = fetchOn('2026-12-22', '--chunks', '4');
    const chunks = path.join(run, 'chunks');
    fs.writeFileSync(path.join(chunks, 'notes.md'), 'mine');
    const { papers, truncated } = fetchOn('2026-12-22', '--chunks', '2');
    const files = fs.readdirSync(chunks).sort();
    expect(files).toEqual(['chunk-01.md', 'chunk-02.md', 'notes.md']);
    const listed = files.flatMap(
      (f) => fs.readFileSync(path.join(chunks, f), 'utf8').match(/^## \S+/gm) ?? []
    );
    expect(listed.sort()).toEqual(papers.map((p) => `## ${p.id}`).sort());
    expect(truncated).toEqual([]);
    // Two runs of the CLI can exceed the default limit on a busy machine.
  }, 20_000);

  it('leaves seen.json alone when it refuses a failed briefing', () => {
    const { run } = fetchOn('2026-12-22');
    fs.writeFileSync(path.join(run, 'briefing.json'), '{"date":"2026-12-22","papers":[]}');
    fs.writeFileSync(path.join(run, 'validation.json'), '{"ok":false}');
    const { status, stderr } = runner('record', '--run', run, '--state', state);
    expect(status).toBe(1);
    expect(stderr).toContain('refusing to archive');
    expect(fs.existsSync(path.join(state, 'seen.json'))).toBe(false);
  });
});
