import { existsSync, readdirSync, readFileSync } from 'node:fs';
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

function stripComments(source) {
  return source.replace(
    /(['"])(?:\\.|(?!\1)[^\\\n])*\1|\/\*[\s\S]*?\*\/|\/\/.*$/gm,
    (match, quote) => (quote ? match : '')
  );
}

function globToRegex(glob) {
  let pattern = '';
  let i = 0;
  const escape = (ch) => ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const parse = (stopAtCommaOrBrace) => {
    let out = '';
    while (i < glob.length) {
      if (stopAtCommaOrBrace && (glob[i] === ',' || glob[i] === '}')) break;
      if (glob.startsWith('**/', i)) {
        out += '(?:.*/)?';
        i += 3;
      } else if (glob.startsWith('**', i)) {
        out += '.*';
        i += 2;
      } else if (glob[i] === '*') {
        out += '[^/]*';
        i += 1;
      } else if (glob[i] === '?') {
        out += '[^/]';
        i += 1;
      } else if (glob[i] === '{') {
        i += 1;
        const alts = [];
        while (i < glob.length) {
          alts.push(parse(true));
          if (glob[i] === ',') {
            i += 1;
            continue;
          }
          if (glob[i] === '}') i += 1;
          break;
        }
        out += `(?:${alts.join('|')})`;
      } else {
        out += escape(glob[i]);
        i += 1;
      }
    }
    return out;
  };
  pattern = parse(false);
  return new RegExp(`^${pattern}$`);
}

describe('vitest.config.mjs coverage', () => {
  it('matches every *.test.{js,jsx} file under tests/ in exactly one project', () => {
    const config = stripComments(readFileSync(path.join(ROOT, 'vitest.config.mjs'), 'utf8'));
    const rawList = (name) => {
      const match = config.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`));
      expect(match, `missing ${name}`).not.toBeNull();
      return match[1];
    };
    const parseStrings = (block) => [...block.matchAll(/(['"])([^'"]+)\1/g)].map(([, , g]) => g);

    const exceptionsList = parseStrings(rawList('NODE_PROJECT_EXCEPTIONS'));
    for (const file of exceptionsList) {
      expect(existsSync(path.join(ROOT, file)), `missing exception file ${file}`).toBe(true);
    }
    const exceptions = new Set(exceptionsList);
    const nodeGlobs = parseStrings(rawList('NODE_PROJECT_INCLUDE')).map(globToRegex);
    const jsdomBlock = rawList('JSDOM_PROJECT_INCLUDE');
    expect(jsdomBlock).toContain('...NODE_PROJECT_EXCEPTIONS');
    const jsdomGlobs = [...parseStrings(jsdomBlock), ...exceptionsList].map(globToRegex);

    const files = walk(TESTS_DIR);
    expect(files.length).toBeGreaterThan(50);
    const bad = [];
    for (const file of files) {
      const inNode = nodeGlobs.some((re) => re.test(file)) && !exceptions.has(file);
      const inJsdom = jsdomGlobs.some((re) => re.test(file));
      if (inNode === inJsdom) {
        bad.push({ file, inNode, inJsdom });
      }
    }
    expect(bad).toEqual([]);
  });
});
