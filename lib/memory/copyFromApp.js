// Copies the profile, editorial notes, and feedback that the app keeps in the
// browser into the memory folder. The browser's own copy stays as it is.
// Copying again adds only what is new.

import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { localDateStr } from '../dates.js';
import { atomicWriteFile } from '../persistence/coldStore.js';
import { NOTE_SCOPE_INFO, NOTE_SCOPES, addRules } from '../profile/editorialNotes.js';
import { BLANK_PROFILE_TEMPLATE } from '../profile/starterTemplates.js';
import {
  FORMAT,
  MemoryFolderError,
  appendReactions,
  finishedRuns,
  readConfig,
  readReactions,
  readRun,
  readText,
} from './folder.js';
import { linesFor, timeOf, toReaction } from './reactions.js';

const FULL_READS = 12; // The number in the skill's own setup (rules/memory.md).
const EMPTY_RULES = `${NOTE_SCOPES.map((scope) => `## ${NOTE_SCOPE_INFO[scope].label}`).join('\n\n')}\n`;

async function archiveProfile(dir) {
  const history = path.join(dir, 'profile-history');
  await fs.mkdir(history, { recursive: true });
  const day = localDateStr();
  for (let number = 1; ; number += 1) {
    const name = number === 1 ? day : `${day}-${number}`;
    try {
      await fs.copyFile(
        path.join(dir, 'profile.md'),
        path.join(history, `${name}.md`),
        constants.COPYFILE_EXCL
      );
      return;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
}

/** Returns what happened to the profile: 'added', 'same', 'replaced' or 'kept'. */
async function copyProfile(dir, inFolder, content, replace) {
  if (inFolder === content) return 'same';
  if (inFolder && !(replace && content)) return 'kept';
  if (inFolder) await archiveProfile(dir);
  await atomicWriteFile(path.join(dir, 'profile.md'), `${content}\n`);
  return inFolder ? 'replaced' : 'added';
}

// Runs loaded from the app's old briefings carry the briefing's date. The
// skill's runs carry the date of the announcement, so a matching date there
// says nothing.
async function findAppRuns(dir) {
  const byDate = new Map();
  for (const id of await finishedRuns(dir)) {
    if ((await readRun(dir, id))?.form === 'skill') continue;
    const day = id.slice(0, 10);
    // Two runs of one day cannot be told apart by the date.
    byDate.set(day, byDate.has(day) ? null : id);
  }
  return byDate;
}

/** Returns how many reactions were added, and how many said nothing new. */
async function copyReactions(dir, events) {
  const runs = await findAppRuns(dir);
  const reactions = events
    .map((event) => toReaction(event, runs.get(event?.briefingDate) ?? null))
    .filter(Boolean)
    .sort((a, b) => timeOf(a) - timeOf(b));
  const known = await readReactions(dir);
  const lines = [];
  let added = 0;
  for (const reaction of reactions) {
    const next = linesFor(reaction, known);
    if (next.length) added += 1;
    known.push(...next);
    lines.push(...next);
  }
  await appendReactions(dir, lines);
  return { added, notNew: reactions.length - added };
}

/**
 * @param {string} dir  the memory folder, which is made when it does not exist
 * @param {{ profile: string, replaceProfile?: boolean, notes: object[],
 *   events: object[], categories: string[] }} app
 *   `replaceProfile` lets the app's profile take the place of a different one
 *   in the folder, which then moves to profile-history.
 * @throws {MemoryFolderError}
 */
export async function copyFromApp(dir, { profile, replaceProfile, notes, events, categories }) {
  // An unfilled template says nothing about the reader.
  const text = profile.replace(/\r\n/g, '\n').trim();
  const content = text === BLANK_PROFILE_TEMPLATE ? '' : text;
  const isNew = !(await readConfig(dir));
  const inFolder = (await readText(path.join(dir, 'profile.md')))?.trim();
  if (!content && !inFolder) throw new MemoryFolderError('Write your research profile first.');
  if (isNew) {
    if (!categories.length) throw new MemoryFolderError('Choose your arXiv categories first.');
    await fs.mkdir(dir, { recursive: true });
    const config = { format: FORMAT, categories, fullReads: FULL_READS };
    await atomicWriteFile(path.join(dir, 'config.json'), `${JSON.stringify(config, null, 2)}\n`);
  }
  const profileResult = await copyProfile(dir, inFolder, content, replaceProfile);
  const rules = await readText(path.join(dir, 'learned.md'));
  const withNotes = addRules(rules ?? EMPTY_RULES, notes);
  if (withNotes.text !== rules) {
    await atomicWriteFile(path.join(dir, 'learned.md'), withNotes.text);
  }
  return {
    profile: profileResult,
    notes: { added: withNotes.added, leftOut: withNotes.leftOut },
    reactions: await copyReactions(dir, events),
  };
}
