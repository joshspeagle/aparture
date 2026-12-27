// Text that restates code or other text, where nothing else fails when one
// side changes: the headless runner's page in the docs, and the files that the
// agent skill (.claude/skills/aparture/) names. The skill's own commands are checked in tests/skill/ with pytest.

import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const SKILL_DIR = path.join(ROOT, '.claude/skills/aparture');
const RUNNER_PAGE = readFileSync(path.join(ROOT, 'docs/add-ons/headless-runner.md'), 'utf8');

describe('the headless runner and its page in the docs', () => {
  const help = execFileSync(process.execPath, ['bin/aparture.mjs', 'help'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  const flagsIn = (text) => new Set(text.match(/--[a-z][a-z-]*/g) ?? []);

  // Each command's block in the help text starts at a two-space indent and
  // lists its flags. In the docs, each command has a row in one table.
  const inHelp = new Map();
  for (const block of help.split(/\n(?= {2}[a-z]+\s{2,})/).slice(1)) {
    const command = block.match(/^ {2}([a-z]+)/)[1];
    if (command !== 'help') inHelp.set(command, flagsIn(block));
  }
  const inDocs = new Map(
    [...RUNNER_PAGE.matchAll(/^\| `([a-z]+)`\s*\|([^|]*)\|/gm)].map((m) => [m[1], flagsIn(m[2])])
  );

  it('the table lists every command with every flag that the help text gives', () => {
    expect([...inDocs.keys()].sort()).toEqual([...inHelp.keys()].sort());
    for (const [command, flags] of inHelp) {
      expect([...inDocs.get(command)].sort(), command).toEqual([...flags].sort());
    }
  });

  it('the commands on the page use flags that exist', () => {
    const calls = [...RUNNER_PAGE.matchAll(/node bin\/aparture\.mjs ([a-z]+)([^\n`]*)/g)];
    expect(calls.map((m) => m[1])).toContain('brief');
    for (const [, command, rest] of calls) {
      if (command === 'help') continue;
      for (const flag of flagsIn(rest)) {
        expect(inHelp.get(command)?.has(flag), `${command} ${flag}`).toBe(true);
      }
    }
  });
});

describe('skill files', () => {
  it('the podcast format names the banned words', () => {
    const format = readFileSync(path.join(SKILL_DIR, 'podcast/format.md'), 'utf8');
    for (const word of ['novel', 'breakthrough', 'paradigm-shift']) {
      expect(format).toContain(word);
    }
  });

  it('every file of the skill that its instructions name exists', () => {
    const text = readdirSync(SKILL_DIR, { recursive: true })
      .filter((file) => file.endsWith('.md'))
      .map((file) => readFileSync(path.join(SKILL_DIR, file), 'utf8'))
      .join('\n');
    const named = new Set(
      text.match(/\b(rules|page|scripts|podcast)\/[a-z-]+\.[a-z]+|\bFORMAT\.md/g)
    );
    expect(named.size).toBeGreaterThan(5);
    for (const file of named) {
      expect(existsSync(path.join(SKILL_DIR, file)), file).toBe(true);
    }
  });

  it('the skill has the name and description that products look for', () => {
    const [, header] = readFileSync(path.join(SKILL_DIR, 'SKILL.md'), 'utf8').split('---\n');
    expect(header).toMatch(/^name: aparture$/m);
    // Products refuse a description of more than 1,024 characters.
    const description = header.match(/^description: (.+)$/m)[1];
    expect(description.length).toBeLessThanOrEqual(1024);
  });

  it('.agents/skills/aparture resolves to the skill under .claude/', () => {
    const linkPath = path.join(ROOT, '.agents/skills/aparture');
    let resolved = realpathSync(linkPath);
    if (resolved !== realpathSync(SKILL_DIR)) {
      // On Windows/NTFS checkouts with core.symlinks=false, git writes a plain
      // text file containing the relative target path instead of a symlink.
      const pointer = readFileSync(linkPath, 'utf8').trim();
      resolved = realpathSync(path.resolve(path.dirname(linkPath), pointer));
    }
    expect(resolved).toBe(realpathSync(SKILL_DIR));
  });
});
