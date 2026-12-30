// What a podcast is made from, for a run in the memory folder. The podcast code
// takes a briefing in the form of the app before 2026-12, and the papers with their
// full reports.

import path from 'node:path';
import { notesForScope, parseLearnedMarkdown } from '../profile/editorialNotes.js';
import { readReactions } from '../memory/folder.js';
import { standingReactions } from '../memory/papers.js';
import { readEditable } from '../memory/reader.js';
import { readSavedRun } from '../memory/savedRun.js';
import { MARK } from './briefing.js';

const MAX_AUTHORS = 10;
const READ = { full: 'text only', part: 'text only, in part' };

const namesOf = (authors) =>
  authors.length > MAX_AUTHORS ? [...authors.slice(0, MAX_AUTHORS), 'et al.'] : authors;

/** A text of the page without its figures and its links between papers. */
const plain = (text) =>
  (text ?? '')
    .replace(MARK, (mark, math) => math ?? '')
    .replace(/\[([^\]]+)\]\((?!https?:)[^)\s]+\)/g, '$1')
    .replace(/\[!opinion\]\s*/g, "The briefing's opinion: ")
    .replace(/\[!note\]\s*/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const paragraphs = (...texts) => texts.map(plain).filter(Boolean).join('\n\n');

function briefingForHosts({ headline, lede, themes, also }, papers) {
  const told = themes.flatMap((theme) => theme.papers);
  return {
    executiveSummary: paragraphs(headline, lede),
    themes: [
      ...themes.map(({ title, intro, papers: entries }) => ({
        title,
        argument: plain(intro),
        paperIds: entries.map(({ id }) => id),
      })),
      ...(also.length > 0
        ? [
            {
              title: 'Also worth knowing, from the abstracts alone',
              argument: also
                .map(({ id, line }) => `- “${papers.get(id).title}”: ${plain(line)}`)
                .join('\n'),
              paperIds: also.map(({ id }) => id),
            },
          ]
        : []),
    ],
    papers: told.map(({ id, pitch, text, more, for_reader: forReader, because }) => ({
      arxivId: id,
      title: papers.get(id).title,
      onelinePitch: plain(pitch),
      whyMatters: paragraphs(text, more, forReader, because),
    })),
  };
}

/** The reader's reactions to a paper, in the words of the podcast prompts. */
function engagementOf(reactions = []) {
  const has = (type) => reactions.some((reaction) => reaction.type === type);
  const comments = reactions.map(({ text }) => text).filter(Boolean); // The reason of a skip too.
  return { starred: has('star'), dismissed: has('dismiss'), comments };
}

/**
 * @param {string} dir  the memory folder
 * @param {string} run  the run's id
 * @returns {Promise<{id: string, date: string, briefing: Object, papers: Object[],
 *   profile: string, podcastNotes: string[]}>}
 */
export async function podcastInput(dir, run) {
  const { run: record, papers, briefing, readings } = await readSavedRun(dir, run);
  const reactions = standingReactions(await readReactions(dir));
  const learned = parseLearnedMarkdown(await readEditable(dir, 'learned.md'));
  const told = [...briefing.themes.flatMap((theme) => theme.papers), ...briefing.also];
  return {
    // An old briefing keeps the episode that was made under its own id.
    id: record.source ? path.basename(record.source, '.json') : run,
    date: run.slice(0, 10),
    briefing: briefingForHosts(briefing, papers),
    papers: told.map(({ id }) => {
      const { title, authors, abstract } = papers.get(id);
      const reading = readings.get(id);
      return {
        arxivId: id,
        title,
        authors: namesOf(authors ?? []),
        abstract: abstract ?? '',
        readStatus: READ[reading?.read] ?? 'abstract only',
        fullReport: plain(reading?.text),
        engagement: engagementOf(reactions.get(id)),
      };
    }),
    profile: await readEditable(dir, 'profile.md'),
    podcastNotes: notesForScope(learned, 'podcast').map((note) => note.text),
  };
}
