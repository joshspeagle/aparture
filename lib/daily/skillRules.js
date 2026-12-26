// The agent skill's rules, which the daily run gives to its models word for
// word. The skill and the app then judge papers in the same way.

import fs from 'node:fs/promises';
import path from 'node:path';
import { renderTemplate } from '../llm/renderTemplate.js';

const RULES = '.claude/skills/aparture/rules';

const read = async (...parts) => {
  const text = await fs.readFile(path.join(process.cwd(), ...parts), 'utf8');
  return text.replace(/\r\n/g, '\n');
};

/**
 * The named sections of a rules file, each with its heading.
 *
 * @param {string} file  such as 'grading.md'
 * @param {string[]} headings  second-level headings, without the ##
 */
export async function skillRules(file, headings) {
  const sections = (await read(RULES, file)).split(/\n(?=## )/);
  return headings
    .map((heading) => {
      const section = sections.find((text) => text.startsWith(`## ${heading}\n`));
      if (!section) throw new Error(`${RULES}/${file} has no section "${heading}"`);
      return section.trim();
    })
    .join('\n\n');
}

/** A template of prompts/ with its slots filled. */
export const fillPrompt = async (file, values) =>
  renderTemplate(await read('prompts', file), values);
