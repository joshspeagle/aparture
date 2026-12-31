// The page of a run from what the memory folder keeps of it. brief.js builds the
// first page of a run, with the paper's figures. This one links to them.

import { shortAuthors } from '../shortAuthors.js';
import { readTemplate, fillTemplate } from './page.js';

/** Fit and Strength, or nulls for a grade on an older scale. */
const gradesOf = ({ grades }) => {
  const isCurrent = grades?.scale === 'fit-strength';
  return { fit: isCurrent ? grades.fit : null, strength: isCurrent ? grades.strength : null };
};

/** The reason for a grade, after the grade itself when it is on an older scale. */
function reasonOf(paper) {
  const old = paper.grades?.full ?? paper.grades?.abstract;
  const reason = paper.reason || 'No reason was saved.';
  return old === undefined ? reason : `Grade ${old} of 10. ${reason}`;
}

const figureOf = (id, figure) =>
  figure && {
    id: figure.id,
    caption: figure.caption,
    label: figure.label,
    href: `https://arxiv.org/html/${id}#${figure.id}`,
  };

/**
 * @param {Awaited<ReturnType<import('../memory/savedRun.js').readSavedRun>>} saved
 * @param {string} [template]  the reader's own page
 * @returns {Promise<string>}  the page as HTML
 */
const readStateOf = (paper, reading) => reading?.read ?? (paper.read ? 'full' : 'abstract');

export async function buildSavedPage({ run, papers, briefing, readings }, template) {
  const complete = (entry) => {
    const paper = papers.get(entry.id);
    const reading = readings.get(entry.id);
    return {
      ...entry,
      ...gradesOf(paper),
      title: paper.title,
      authors: shortAuthors(paper.authors),
      read: readStateOf(paper, reading),
      notes: reading?.text ?? '',
      figure: figureOf(entry.id, entry.figure),
    };
  };
  const all = [...papers.values()];
  const date = run.run.slice(0, 10);
  const data = {
    ...briefing,
    run: run.run,
    again: run.again ?? null,
    date,
    covers: { from: date, through: date, categories: run.categories },
    addedLater: run.addedLater,
    counts: {
      screened: run.screened ?? all.length,
      read: all.filter((paper) => readStateOf(paper, readings.get(paper.id)) !== 'abstract').length,
    },
    themes: briefing.themes.map((theme) => ({ ...theme, papers: theme.papers.map(complete) })),
    also: briefing.also.map(complete),
    missed: briefing.missed.map(complete),
    all: all.map((paper) => {
      const { fit, strength } = gradesOf(paper);
      return [paper.id, paper.title, fit, strength, reasonOf(paper), paper.strengthReason ?? ''];
    }),
  };
  return fillTemplate(await readTemplate(template), data);
}
