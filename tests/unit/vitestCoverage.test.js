import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../..');
const TESTS_DIR = path.join(ROOT, 'tests');

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.test\.(js|jsx)$/.test(entry.name)) {
      out.push(path.relative(ROOT, full).replaceAll('\\', '/'));
    }
  }
  return out;
}

function globToRegex(glob) {
  let pattern = '';
  for (let i = 0; i < glob.length; i += 1) {
    if (glob.startsWith('**/', i)) {
      pattern += '(?:.*/)?';
      i += 2;
    } else if (glob.startsWith('**', i)) {
      pattern += '.*';
      i += 1;
    } else if (glob[i] === '*') {
      pattern += '[^/]*';
    } else if (glob[i] === '{') {
      const end = glob.indexOf('}', i + 1);
      if (end === -1) {
        pattern += '\\{';
      } else {
        const opts = glob
          .slice(i + 1, end)
          .split(',')
          .map((opt) => opt.replace(/[.+^${}()|[\]\\]/g, '\\$&'));
        pattern += `(?:${opts.join('|')})`;
        i = end;
      }
    } else {
      pattern += glob[i].replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${pattern}$`);
}

describe('vitest.config.mjs coverage', () => {
  it('matches every *.test.{js,jsx} file under tests/ in at least one project', () => {
    const config = readFileSync(path.join(ROOT, 'vitest.config.mjs'), 'utf8');
    const parseList = (name) => {
      const match = config.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`));
      expect(match, `missing ${name}`).not.toBeNull();
      return [...match[1].matchAll(/'([^']+)'/g)].map(([, glob]) => glob);
    };
    const exceptions = new Set(parseList('NODE_PROJECT_EXCEPTIONS'));
    const nodeGlobs = parseList('NODE_PROJECT_INCLUDE').map(globToRegex);
    const jsdomGlobs = [
      ...parseList('JSDOM_PROJECT_INCLUDE').map(globToRegex),
      ...[...exceptions].map(globToRegex),
    ];

    const files = walk(TESTS_DIR);
    expect(files.length).toBeGreaterThan(50);
    const uncovered = files.filter((file) => {
      const inNode = nodeGlobs.some((re) => re.test(file)) && !exceptions.has(file);
      const inJsdom = jsdomGlobs.some((re) => re.test(file));
      return !inNode && !inJsdom;
    });
    expect(uncovered).toEqual([]);
  });
});
