// One pass over every abstract, with separate grades for fit to the reader and
// for the strength of the work. Every reply is saved when it arrives, so a run
// that stopped goes on from there.

import path from 'node:path';
import { AnalysisWorkerPool } from '../analyzer/rateLimit.js';
import { readBatchRows } from '../llm/batchRows.js';
import { formatPaperBatch } from '../llm/paperBatch.js';
import { isAboutRequest } from './askModel.js';
import { gradeOf, readGrades, writeJson } from './files.js';
import { describePaper, shuffled } from './papers.js';
import { fillPrompt, skillRules } from './skillRules.js';

export const GROUP_SIZE = 40;
const CONCURRENCY = 3;
// So many papers that fail alone, with no grade before them, end the run.
const FAILURES_AT_START = 3;

const SCHEMA = {
  type: 'object',
  required: ['grades'],
  additionalProperties: false,
  properties: {
    grades: {
      type: 'array',
      items: {
        type: 'object',
        // Each reason comes first, so that its grade follows from it.
        required: ['paperIndex', 'reason', 'fit', 'strengthReason', 'strength'],
        additionalProperties: false,
        properties: {
          paperIndex: { type: 'integer' },
          reason: { type: 'string' },
          fit: { type: 'number' },
          strengthReason: { type: 'string' },
          strength: { type: 'number' },
        },
      },
    },
  },
};

function rowErrors({ fit, strength, reason }) {
  const isGrade = (value) => typeof value === 'number' && value >= 0 && value <= 10;
  return [
    ...(isGrade(fit) && isGrade(strength) ? [] : ['fit and strength must be from 0 to 10']),
    ...(typeof reason === 'string' && reason.trim() ? [] : ['reason must not be empty']),
  ];
}

/**
 * @param {object[]} papers
 * @param {Object} options
 * @param {string} options.folder  where the grades are saved, one file for each reply
 * @param {(request: Object) => Promise<Object>} options.ask  see askModel.js
 * @param {string} options.model
 * @param {string} options.reader  the profile with the learned rules
 * @param {Function} options.recall  finds earlier papers (lib/memory/recall.js)
 * @param {string} options.seed
 * @param {(line: string) => void} [options.log]
 * @returns {Promise<{grades: Map<string, {fit: number, strength: number, reason: string}>,
 *   ungraded: {id: string, why: string}[]}>}
 */
export async function gradePapers(papers, options) {
  const { folder, ask, model, reader, recall, seed, log = () => {} } = options;
  const { grades, lastFile } = await readGrades(folder);
  const ungraded = [];
  const rules = await skillRules('grading.md', ['Grades']);

  let nextFile = lastFile + 1;
  const save = async (rows) => {
    const file = path.join(folder, `${String(nextFile++).padStart(2, '0')}.json`);
    await writeJson(file, rows);
    for (const row of rows) grades.set(row[0], gradeOf(row));
    log(`${grades.size} of ${papers.length} papers graded.`);
  };

  const giveUp = ({ id }, why) => {
    ungraded.push({ id, why });
    if (grades.size === 0 && ungraded.length >= FAILURES_AT_START) throw noGrades();
  };
  const noGrades = () =>
    new Error(
      `${model} gave no usable grade. The last problem: ${ungraded.at(-1)?.why ?? 'no papers to grade'}`
    );

  /** Asks for the grades of a group and returns the papers that got none, with the reason. */
  async function askFor(group) {
    const prompt = await fillPrompt('daily-grade.md', {
      reader,
      rules,
      papers: formatPaperBatch(group, (paper) => describePaper(paper, recall)),
    });
    let reply;
    try {
      reply = await ask({ model, prompt, name: 'grades', schema: SCHEMA });
    } catch (error) {
      if (!isAboutRequest(error)) throw error;
      return { left: group, why: error.message };
    }
    const { rows, missing, errors } = readBatchRows(reply, 'grades', group.length, rowErrors);
    if (rows.length > 0) {
      await save(
        rows.map(({ paperIndex, fit, strength, reason, strengthReason }) => [
          group[paperIndex - 1].id,
          fit,
          strength,
          reason.trim(),
          typeof strengthReason === 'string' ? strengthReason.trim() : '',
        ])
      );
    }
    return { left: missing.map((index) => group[index - 1]), why: errors[0] };
  }

  async function gradeGroup(group) {
    const { left, why } = await askFor(group);
    if (left.length === 0) return;
    if (left.length < group.length) return gradeGroup(left);
    if (group.length === 1) return giveUp(group[0], why);
    // Nothing came back. A smaller group can avoid the paper or the length that failed.
    const half = Math.ceil(group.length / 2);
    await gradeGroup(group.slice(0, half));
    await gradeGroup(group.slice(half));
  }

  const open = shuffled(
    papers.filter((paper) => !grades.has(paper.id)),
    `${seed} grades`
  );
  if (open.length === 0) return { grades, ungraded };
  const count = Math.max(1, Math.round(open.length / GROUP_SIZE));
  const groups = Array.from({ length: count }, (_, start) =>
    open.filter((_paper, i) => i % count === start)
  );
  const pool = new AnalysisWorkerPool({ concurrency: CONCURRENCY });
  await pool.run(groups, async (group) => {
    try {
      await gradeGroup(group);
    } catch (error) {
      // The other groups would fail in the same way, and this one is asked for again.
      error.fatal = true;
      throw error;
    }
  });
  if (grades.size === 0) throw noGrades();
  return { grades, ungraded };
}
