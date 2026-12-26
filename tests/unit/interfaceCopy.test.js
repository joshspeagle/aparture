// POSITIONING.md section 9 rules out em-dashes in interface text.

import { it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const withoutComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');

it('no component or hook shows an em-dash', () => {
  const root = join(import.meta.dirname, '../..');
  const offenders = ['components', 'hooks'].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true })
      .filter((file) => /\.jsx?$/.test(file))
      .filter((file) =>
        /\u2014|\\u2014|&mdash;/.test(withoutComments(readFileSync(join(root, dir, file), 'utf8')))
      )
  );
  expect(offenders).toEqual([]);
});
