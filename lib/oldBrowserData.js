// What the app before 2026-12 kept in this browser. The app copies it into the memory
// folder when the reader asks, and leaves it where it is.

import { localDateStr } from './dates.js';
import { BLANK_PROFILE_TEMPLATE } from './profile/starterTemplates.js';

const isWritten = (text) => Boolean(text?.trim?.()) && text.trim() !== BLANK_PROFILE_TEMPLATE;

const read = (key) => {
  try {
    return JSON.parse(window.localStorage.getItem(key)) ?? {};
  } catch {
    return {};
  }
};

/**
 * @returns {{profile: string, notes: object[], events: object[], categories: string[],
 *   unsaved: object[], profiles: {name: string, text: string}[]} | null}  null when this browser holds none.
 *   `profiles` are the named ones, the one in use included, and then their earlier texts. `unsaved` are briefings
 *   that the old app could not write to reports/briefings
 */
export function readOldBrowserData() {
  const profile = read('aparture-profile');
  const { events } = read('aparture-feedback');
  const { config } = read('arxivAnalyzerState');
  const unsaved = read('aparture-briefings-unsaved');
  const named = Object.entries(read('aparture-profiles')).map(([name, saved]) => ({
    name: `“${name}”`,
    text: saved?.content,
  }));
  const earlier = (Array.isArray(profile.revisions) ? profile.revisions : []).map((revision) => ({
    name: `“${revision?.profileName ?? 'Profile'}” until ${localDateStr(new Date(revision?.createdAt ?? 0))}`,
    text: revision?.content,
  }));
  const profiles = [...named, ...earlier].filter(({ text }) => isWritten(text));
  const found = {
    profile: isWritten(profile.content) ? profile.content : '',
    notes: Array.isArray(profile.notes) ? profile.notes : [],
    events: Array.isArray(events) ? events : [],
    categories: Array.isArray(config?.selectedCategories) ? config.selectedCategories : [],
    unsaved: Array.isArray(unsaved) ? unsaved : [],
    profiles,
  };
  const isEmpty = [found.profile, found.notes, found.events, found.unsaved, profiles].every(
    (part) => part.length === 0
  );
  return isEmpty ? null : found;
}
