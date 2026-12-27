import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pageOfBriefing } from '../../../lib/daily/briefings.js';
import { buildSavedPage } from '../../../lib/daily/savedPage.js';
import * as folder from '../../../lib/memory/folder.js';
import { readObjects, readReactions, withFolderLock } from '../../../lib/memory/folder.js';
import { saveFromPage } from '../../../lib/memory/pageReactions.js';
import { loadPastBriefings } from '../../../lib/memory/pastBriefings.js';
import { folderLockPath } from '../../../lib/memory/lock.js';
import { freeRunId, readingOf, saveRun } from '../../../lib/memory/saveRun.js';
import { getColdStoreDir } from '../../../lib/persistence/coldStore.js';

let dir;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-'));
  fs.writeFileSync(path.join(dir, 'config.json'), '{"format": 1}');
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('pipeline, CLI, and memory parity fixes', () => {
  it('expands leading tilde in APARTURE_REPORTS_DIR', () => {
    vi.stubEnv('APARTURE_REPORTS_DIR', '~/custom-reports');
    expect(getColdStoreDir('runs')).toBe(path.join(os.homedir(), 'custom-reports', 'runs'));
  });

  it('handles top-level --help/-h, rejects non-finite limit, and rejects unknown flags', () => {
    for (const flag of ['--help', '-h']) {
      const res = spawnSync(process.execPath, ['bin/aparture.mjs', flag], { encoding: 'utf8' });
      expect(res.status).toBe(0);
      expect(res.stdout).toContain('aparture <command>');
    }
    const inf = spawnSync(process.execPath, ['bin/aparture.mjs', 'choose', '--limit', 'Infinity'], {
      encoding: 'utf8',
    });
    expect(inf.status).toBe(1);
    const bad = spawnSync(process.execPath, ['bin/aparture.mjs', 'choose', '--bogus'], {
      encoding: 'utf8',
    });
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain('--bogus');

    const latestHelp = spawnSync(
      process.execPath,
      ['bin/aparture.mjs', 'choose', '--latest', '-h'],
      {
        encoding: 'utf8',
      }
    );
    expect(latestHelp.status).toBe(0);
    expect(latestHelp.stdout).toContain('aparture <command>');

    const emptyRun = spawnSync(process.execPath, ['bin/aparture.mjs', 'choose', '--run', ''], {
      encoding: 'utf8',
    });
    expect(emptyRun.status).toBe(1);
    expect(emptyRun.stderr).toContain('--run needs a folder');
  });

  it('rejects JSON arrays in readObjects and sorts reactions including timezone offsets', async () => {
    const file = path.join(dir, 'items.jsonl');
    fs.writeFileSync(file, '[1,2]\n{"ok":true}\n');
    expect(await readObjects(file)).toEqual([{ ok: true }]);

    fs.writeFileSync(
      path.join(dir, 'feedback.jsonl'),
      [
        JSON.stringify({ at: '2026-12-25T10:00:00Z', type: 'star', id: '2612.00001' }),
        JSON.stringify({ at: '2026-12-24T10:00:00.500Z', type: 'star', id: '2612.00002' }),
        JSON.stringify({ at: '2026-12-24T10:00:00Z', type: 'star', id: '2612.00003' }),
        JSON.stringify({ at: '2026-12-24T12:00:00+02:00', type: 'star', id: '2612.00004' }),
      ].join('\n') + '\n'
    );
    const sorted = await readReactions(dir);
    expect(sorted.map((r) => r.id)).toEqual([
      '2612.00003',
      '2612.00004',
      '2612.00002',
      '2612.00001',
    ]);
  });

  it('locks folders across processes without creating absent folders or blocking on stale self-PID', async () => {
    const absent = path.join(dir, 'absent');
    const res = await withFolderLock(absent, async () => {
      expect(fs.existsSync(absent)).toBe(false);
      return 42;
    });
    expect(res).toBe(42);
    expect(fs.existsSync(absent)).toBe(false);

    // A stale lock carrying our own PID (e.g., reused after container restart) is reclaimed.
    const lock = folderLockPath(dir);
    fs.mkdirSync(path.dirname(lock), { recursive: true, mode: 0o700 });
    fs.writeFileSync(lock, String(process.pid));
    expect(await withFolderLock(dir, async () => 'reclaimed')).toBe('reclaimed');
    expect(fs.existsSync(lock)).toBe(false);

    const events = [];
    let releaseParent;
    const parentEntered = new Promise((resolve) => {
      releaseParent = resolve;
    });
    let letParentFinish;
    const parentGate = new Promise((resolve) => {
      letParentFinish = resolve;
    });
    const parent = withFolderLock(dir, async () => {
      events.push('parent-start');
      releaseParent();
      await parentGate;
      events.push('parent-end');
    });
    await parentEntered;
    const child = new Promise((resolve, reject) => {
      const proc = spawn(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `import { withFolderLock } from './lib/memory/folder.js'; await withFolderLock(${JSON.stringify(dir)}, async () => { console.log('child'); });`,
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] }
      );
      let stdout = '';
      let stderr = '';
      proc.stdout.on('data', (chunk) => {
        stdout += chunk;
      });
      proc.stderr.on('data', (chunk) => {
        stderr += chunk;
      });
      proc.on('error', reject);
      proc.on('close', (code) => {
        if (code !== 0) reject(new Error(`child exited ${code}: ${stderr}`));
        else {
          events.push(stdout.trim());
          resolve();
        }
      });
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(events).toEqual(['parent-start']);
    letParentFinish();
    await Promise.all([parent, child]);
    expect(events).toEqual(['parent-start', 'parent-end', 'child']);
  });

  it('serializes concurrent saveRun calls and rejects undefined key on corrupt run.json', async () => {
    const id = '2612.00001';
    const makeRun = (runId, key) => ({
      run: runId,
      key,
      form: 'app',
      screened: 1,
      coveredThrough: runId,
      categories: ['stat.ME'],
      models: {},
      gaps: [],
      source: null,
    });
    const paper = {
      id,
      title: 'Shared Paper',
      authors: ['A'],
      categories: ['stat.ME'],
      abstract: 'Abs.',
      verdict: null,
      grades: { scale: 'fit-strength', fit: 8, strength: 6 },
      summary: '',
      reason: 'r',
      read: true,
      shown: true,
    };
    const briefing = { headline: 'H', lede: 'L', themes: [], also: [], missed: [] };
    await Promise.all([
      saveRun(dir, makeRun('2026-12-24', 'k1'), {
        papers: [paper],
        notes: new Map([[id, `# Shared\n\narXiv:${id}. Run 2026-12-24, m.\n\nRUN_1`]]),
        briefing,
      }),
      saveRun(dir, makeRun('2026-12-25', 'k2'), {
        papers: [paper],
        notes: new Map([[id, `# Shared\n\narXiv:${id}. Run 2026-12-25, m.\n\nRUN_2`]]),
        briefing,
      }),
    ]);
    const noteText = fs.readFileSync(path.join(dir, 'notes', `${id}.md`), 'utf8');
    expect(noteText).toContain('RUN_1');
    expect(noteText).toContain('RUN_2');

    fs.mkdirSync(path.join(dir, 'runs', '2026-12-26'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'runs', '2026-12-26', 'run.json'), '{corrupt');
    expect(await freeRunId(dir, '2026-12-26', undefined)).toBe('2026-12-26-2');
  });

  it('parses Read: abstract and excludes abstract-only readings from savedPage counts.read', async () => {
    const id = '2612.00001';
    const run = {
      run: '2026-12-24',
      key: 'k1',
      form: 'app',
      screened: 1,
      coveredThrough: '2026-12-24',
      categories: ['stat.ME'],
      models: {},
      gaps: [],
      source: null,
    };
    const papers = [
      {
        id,
        title: 'Abstract Only',
        authors: ['A'],
        categories: ['stat.ME'],
        abstract: 'Abs.',
        verdict: null,
        grades: { scale: 'fit-strength', fit: 8, strength: 6 },
        summary: '',
        reason: 'r',
        read: false,
        shown: true,
      },
    ];
    const notes = new Map([
      [id, `# Abstract Only\n\narXiv:${id}. Run 2026-12-24, m. Read: abstract.\n\nNotes.`],
    ]);
    const briefing = { headline: 'H', lede: 'L', themes: [], also: [], missed: [] };
    await saveRun(dir, run, { papers, notes, briefing });
    expect((await readingOf(dir, id, '2026-12-24')).read).toBe('abstract');
    const html = await buildSavedPage({
      run,
      papers: new Map([[id, { ...papers[0], read: true }]]),
      briefing,
      readings: new Map([[id, { read: 'abstract', text: 'Notes.' }]]),
    });
    const data = JSON.parse(
      html.split('/* APARTURE-DATA-START */')[1].split('/* APARTURE-DATA-END */')[0]
    );
    expect(data.counts.read).toBe(0);
    // pageOfBriefing tolerates a null config when no config.json exists yet.
    const spy = vi.spyOn(folder, 'readConfig').mockResolvedValueOnce(null);
    try {
      expect((await pageOfBriefing(dir, '2026-12-24')).html).toContain('headline');
    } finally {
      spy.mockRestore();
    }
  });

  it('strips only a single leading colon and marks bare note reactions unread', async () => {
    const run = {
      run: '2026-12-24',
      key: 'k1',
      form: 'app',
      screened: 0,
      coveredThrough: '2026-12-24',
      categories: ['stat.ME'],
      models: {},
      gaps: [],
      source: null,
    };
    await saveRun(dir, run, {
      papers: [],
      notes: new Map(),
      briefing: { headline: 'H', lede: 'L', themes: [], also: [], missed: [] },
    });
    const res = await saveFromPage(
      dir,
      'My reactions to the aparture briefing of 2026-12-24, run 2026-12-24:\n::weird\nnote 1 (2612.00001)'
    );
    expect(res.added).toBe(0);
    expect(res.unread).toEqual(['::weird', 'note 1 (2612.00001)']);
  });

  it('deduplicates verdict-change reactions within one loadPastBriefings batch', async () => {
    const reports = path.join(dir, 'reports');
    fs.mkdirSync(path.join(reports, 'briefings'), { recursive: true });
    vi.stubEnv('APARTURE_REPORTS_DIR', reports);
    const makeSaved = (name, ts) => ({
      date: '2026-12-20',
      timestamp: ts,
      briefing: { papers: [] },
      pipelineArchive: {
        finalRanking: [
          {
            arxivId: '2612.00001',
            title: 'T',
            originalVerdict: 'MAYBE',
            filterVerdict: 'YES',
          },
        ],
      },
      generationMetadata: { categories: ['stat.ME'] },
      id: name,
    });
    fs.writeFileSync(path.join(reports, 'briefings', 'a.json'), JSON.stringify(makeSaved('a', 1)));
    fs.writeFileSync(path.join(reports, 'briefings', 'b.json'), JSON.stringify(makeSaved('b', 2)));
    await loadPastBriefings(dir);
    const reactions = await readReactions(dir);
    expect(reactions.filter((r) => r.type === 'verdict-change')).toHaveLength(1);
  });
});
