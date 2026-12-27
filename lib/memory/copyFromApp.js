// Copies what the app before 2026-12 kept into the memory folder: the profile, the
// editorial notes and the feedback of a browser, and the briefings in
// reports/briefings. Those stay as they are, and copying again adds only what is new.

import path from 'node:path';
import { addRules } from '../profile/editorialNotes.js';
import { BLANK_PROFILE_TEMPLATE } from '../profile/starterTemplates.js';
import {
  MemoryFolderError,
  appendReactions,
  finishedRuns,
  readConfig,
  readReactions,
  readRun,
  readText,
} from './folder.js';
import { loadPastBriefings } from './pastBriefings.js';
import { makeFolder, readEditable, saveSettings, writeEditable } from './reader.js';
import { linesFor, timeOf, toReaction } from './reactions.js';

/** Returns what happened to the profile: 'added', 'same', 'replaced' or 'kept'. */
async function copyProfile(dir, inFolder, content, replace) {
  if (inFolder === content) return 'same';
  if (inFolder && !(replace && content)) return 'kept';
  await writeEditable(dir, 'profile.md', `${content}\n`);
  return inFolder ? 'replaced' : 'added';
}

// Runs loaded from the app's old briefings carry the briefing's date. Other
// runs carry the date of the announcement, so a matching date there says nothing.
async function findAppRuns(dir) {
  const byDate = new Map();
  for (const id of await finishedRuns(dir)) {
    if ((await readRun(dir, id))?.form !== 'loaded') continue;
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
 *   events: object[], categories: string[], unsaved?: object[] }} app
 *   `replaceProfile` lets the app's profile take the place of a different one
 *   in the folder, which then moves to profile-history. `unsaved` holds the
 *   briefings that never reached reports/briefings.
 * @throws {MemoryFolderError}
 */
export async function copyFromApp(dir, app) {
  const { profile, replaceProfile, notes, events, categories, unsaved } = app;
  // An unfilled template says nothing about the reader.
  const text = profile.replace(/\r\n/g, '\n').trim();
  const content = text === BLANK_PROFILE_TEMPLATE ? '' : text;
  const settings = await readConfig(dir);
  const inFolder = (await readText(path.join(dir, 'profile.md')))?.trim();
  if (!content && !inFolder) throw new MemoryFolderError('Write your research profile first.');
  if (!settings && !categories.length) {
    throw new MemoryFolderError('Choose your arXiv categories first.');
  }
  await makeFolder(dir);
  // A folder that was made by saving a profile has none yet.
  const needsCategories = !settings?.categories?.length && categories.length > 0;
  if (needsCategories) await saveSettings(dir, { categories });
  const profileResult = await copyProfile(dir, inFolder, content, replaceProfile);
  const withNotes = addRules(await readEditable(dir, 'learned.md'), notes);
  if (withNotes.added > 0) await writeEditable(dir, 'learned.md', withNotes.text);
  // First, because the reactions name the runs that they belong to.
  const briefings = await loadPastBriefings(dir, unsaved);
  return {
    profile: profileResult,
    categories: needsCategories,
    briefings,
    notes: { added: withNotes.added, leftOut: withNotes.leftOut },
    reactions: await copyReactions(dir, events),
  };
}
