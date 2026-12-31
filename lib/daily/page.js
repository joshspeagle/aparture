// Fills the skill's page template with a briefing. This is the page half of
// `build` in the skill's scripts/aparture.py.

import fs from 'node:fs/promises';
import path from 'node:path';
import { isAbortError } from '../abort.js';
import { figureReuseAllowed } from '../arxiv/license.js';
import { shortAuthors } from '../shortAuthors.js';

const TEMPLATE = '.claude/skills/aparture/page/template.html';
const MAX_FIGURE_BYTES = 2_000_000;

// Each comment ends at its first "-->", so that a file with many comments takes no time.
const SVG =
  /^\ufeff?\s*(?:<\?xml[^>]*>\s*)?(?:<!--(?:(?!-->)[\s\S])*-->\s*|<!DOCTYPE[^>]*>\s*)*<svg\b/;

/** The image as a data address, or null when it is no PNG, JPEG or SVG, or too large. */
function imageData(image) {
  if (!image || image.length > MAX_FIGURE_BYTES) return null;
  const start = image.subarray(0, 4).toString('latin1');
  const kind =
    start === '\x89PNG'
      ? 'png'
      : start.startsWith('\xff\xd8\xff')
        ? 'jpeg'
        : SVG.test(image.subarray(0, 5000).toString('utf8'))
          ? 'svg+xml'
          : null;
  return kind && `data:image/${kind};base64,${image.toString('base64')}`;
}

/** A paper's figure for the page: the image where its license allows a copy, and a link. */
async function pageFigure({ id, figure }, { license }, source, { get, log }) {
  if (!figure) return null;
  const found = source.figures.find((other) => other.id === figure.id);
  const page = `https://arxiv.org/html/${id}`;
  const result = {
    id: figure.id,
    caption: figure.caption,
    label: found.caption.match(/^(Figure|Fig\.?|Table)\s*\w+/)?.[0] ?? 'Figure',
    href: `${page}#${figure.id}`,
  };
  if (!figureReuseAllowed(license)) return result;
  try {
    // A page gives an image's address as 2612.00001v1/x1.png or as x1.png.
    const base = found.src.startsWith(id) ? 'https://arxiv.org/html/' : `${page}/`;
    const { href, origin } = new URL(found.src, base);
    const data = origin === 'https://arxiv.org' ? imageData(await get(href)) : null;
    if (data) return { ...result, data, license };
  } catch (error) {
    if (isAbortError(error)) throw error;
    log(`${id}: the page links to its figure. ${error.message}`);
  }
  return result;
}

/** The page template: the reader's own, or the skill's. */
export const readTemplate = (file) =>
  fs.readFile(file ?? path.join(process.cwd(), TEMPLATE), 'utf8');

// Opens a side note or an opinion.
const MARK = /\[!(?:note|opinion)\]\s*/g;

/** Puts the data into the template. "<" could end the script element that holds it. */
export function fillTemplate(template, data) {
  const text = JSON.stringify(data);
  // The reader's own page can be from before these marks.
  const json = (template.includes('[!(note|opinion)') ? text : text.replace(MARK, ''))
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
  const places = [
    ['/* APARTURE-DATA-START */', json, '/* APARTURE-DATA-END */'],
    ['<!-- APARTURE-VISUALS-START -->', '', '<!-- APARTURE-VISUALS-END -->'],
  ];
  return places.reduce((page, [start, content, end]) => {
    const from = page.indexOf(start);
    const to = page.indexOf(end, from);
    if (from === -1 || to === -1) throw new Error('The page template has lost its markers.');
    return `${page.slice(0, from + start.length)}\n${content}\n${page.slice(to)}`;
  }, template);
}

/**
 * @param {Object} briefing
 * @param {Object} input
 * @param {string} input.run  the run's id
 * @param {Object} input.day  the contents of RUN/papers/01.json
 * @param {Map<string, {fit: number, strength: number, reason: string}>} input.grades
 * @param {import('./briefing.js').Material} input.material
 * @param {{text: string, rules: string}} [input.profile]  the profile and the learned rules
 * @param {string} [input.template]  the reader's own page
 * @param {Function} input.get  see arxivPages.js
 * @param {(line: string) => void} input.log
 * @returns {Promise<string>}  the page as HTML
 */
export async function buildPage(briefing, input) {
  const { run, day, grades, material, get, log } = input;
  const { papers, notes, texts } = material;
  const complete = (entry) => {
    const paper = papers.get(entry.id);
    const { fit = null, strength = null } = grades.get(entry.id) ?? {};
    const authors = shortAuthors(paper.authors);
    return {
      ...entry,
      title: paper.title,
      authors,
      fit,
      strength,
      read: notes.get(entry.id)?.read ?? 'abstract',
    };
  };
  const themes = [];
  for (const theme of briefing.themes) {
    const full = [];
    for (const entry of theme.papers) {
      const { read, minutes, text } = notes.get(entry.id);
      const source = texts.get(entry.id);
      const figure = await pageFigure(entry, papers.get(entry.id), source, { get, log });
      full.push({ ...complete(entry), read, minutes, notes: text, html: source.html, figure });
    }
    themes.push({ ...theme, papers: full });
  }
  const { from, through, categories } = day;
  const data = {
    ...briefing,
    run,
    date: through,
    covers: { from, through, categories },
    addedLater: day.addedLater,
    counts: { screened: papers.size, read: notes.size },
    themes,
    also: briefing.also.map(complete),
    missed: briefing.missed.map(complete),
    all: [...papers.values()].map(({ id, title }) => {
      const {
        fit = null,
        strength = null,
        reason = 'No grade.',
        strengthReason = '',
      } = grades.get(id) ?? {};
      return [id, title, fit, strength, reason, strengthReason];
    }),
    profile: input.profile,
  };
  return fillTemplate(await readTemplate(input.template), data);
}
