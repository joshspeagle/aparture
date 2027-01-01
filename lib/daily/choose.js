// Ranks the best papers against each other and chooses the ones to read in full.

import { isAbortError } from '../abort.js';
import { formatPaperBatch } from '../llm/paperBatch.js';
import { isAboutRequest } from './askModel.js';
import { describePaper, shuffled } from './papers.js';
import { fillPrompt, skillRules } from './skillRules.js';

// The skill's `shortlist` command has the same limits.
const SHORTLIST_SIZE = 60;
export const SHORTLIST_MIN_FIT = 3;
// rules/grading.md, "Choosing".
export const READ_MIN_FIT = 6;
export const READ_MIN_STRENGTH = 7;

const listOfNumbers = { type: 'array', items: { type: 'integer' } };
const SCHEMA = {
  type: 'object',
  required: ['order', 'read'],
  additionalProperties: false,
  properties: { order: listOfNumbers, read: listOfNumbers },
};

/**
 * The papers behind a list of indices, without repeats and unknown numbers. A
 * list with a 0 counts from 0, so every number in it names another paper.
 */
function named(numbers, papers) {
  if (!Array.isArray(numbers) || numbers.includes(0)) return [];
  return [...new Set(numbers.map((n) => papers[n - 1]).filter(Boolean))];
}

/**
 * @param {object[]} papers
 * @param {Map<string, {fit: number, strength: number, reason: string}>} grades
 * @param {Object} options
 * @param {(request: Object) => Promise<Object>} options.ask  see askModel.js
 * @param {string} options.model
 * @param {string} options.reader  the profile with the learned rules
 * @param {Function} options.recall  finds earlier papers (lib/memory/recall.js)
 * @param {number} options.fullReads  the most papers to read in full
 * @param {string} options.seed
 * @returns {Promise<{order: string[], read: string[], isRanked: boolean}>}
 *   the ids of the best papers, best first, and those to read. `isRanked` is
 *   false when the order comes from the grades alone.
 */
export async function choosePapers(papers, grades, options) {
  const { ask, model, reader, recall, fullReads, seed } = options;
  const gradeOf = (paper) => grades.get(paper.id);
  const isGood = (paper) =>
    gradeOf(paper).fit >= READ_MIN_FIT && gradeOf(paper).strength >= READ_MIN_STRENGTH;
  const byGrade = papers
    // The reader's own papers get a line on the page, and are not ranked.
    .filter((paper) => !paper.own && gradeOf(paper)?.fit >= SHORTLIST_MIN_FIT)
    .sort((a, b) => {
      const [x, y] = [gradeOf(a), gradeOf(b)];
      // As in "Ranking": Strength orders the papers that fit, and Fit the others behind them.
      const belongs = (grade) => grade.fit >= READ_MIN_FIT;
      if (belongs(x) !== belongs(y)) return belongs(y) - belongs(x);
      return belongs(x)
        ? y.strength - x.strength || y.fit - x.fit
        : y.fit - x.fit || y.strength - x.strength;
    })
    .slice(0, SHORTLIST_SIZE);
  const result = (order, chosen, isRanked) => {
    const good = order.filter(isGood);
    // On a day without a good one, the best of the others gives the briefing something to say.
    const next = order.filter((paper) => gradeOf(paper).fit >= READ_MIN_FIT).slice(0, 1);
    const readable = good.length > 0 ? good : next;
    const picked = readable.filter((paper) => chosen.includes(paper));
    const read = (picked.length > 0 ? picked : readable).slice(0, fullReads);
    return { order: order.map(({ id }) => id), read: read.map(({ id }) => id), isRanked };
  };
  if (byGrade.length < 2) return result(byGrade, [], true);

  const shown = shuffled(byGrade, `${seed} choice`);
  const prompt = await fillPrompt('daily-choose.md', {
    reader,
    fullReads,
    rules: await skillRules('grading.md', ['Ranking', 'Choosing']),
    papers: formatPaperBatch(shown, (paper) => {
      const { fit, strength, reason, strengthReason } = gradeOf(paper);
      const why = strengthReason ? `${reason} Strength: ${strengthReason}` : reason;
      return describePaper(paper, recall, `Fit ${fit}, Strength ${strength}. ${why}`);
    }),
  });
  const request = { model, prompt, name: 'choice', schema: SCHEMA };
  let best = { order: [], read: [] };
  // A ranking that names less than half of the papers says little about the rest.
  const isUsable = () => best.order.length >= shown.length / 2;
  for (let replies = 0; replies < 2 && best.order.length < shown.length; replies++) {
    let reply;
    try {
      reply = await ask(request);
    } catch (error) {
      if (isAbortError(error) || (!isAboutRequest(error) && !isUsable())) throw error;
      break;
    }
    const order = named(reply?.order, shown);
    if (order.length > best.order.length) best = { order, read: named(reply?.read, shown) };
  }
  if (!isUsable()) return result(byGrade, [], false);
  const forgotten = byGrade.filter((paper) => !best.order.includes(paper));
  return result([...best.order, ...forgotten], best.read, true);
}
