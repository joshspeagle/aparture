import { describe, it, expect } from 'vitest';
import { announcementDaysSince, expectedAnnouncementDate } from '../../../lib/arxiv/coverage.js';

describe('expectedAnnouncementDate', () => {
  // https://info.arxiv.org/help/availability.html, with 20:00 ET as the next
  // UTC day. December is on standard time, July on daylight time.
  it.each([
    ['Monday before the cutoff', '2026-12-14T18:59:00Z', '2026-12-15'],
    ['Monday after the cutoff', '2026-12-14T19:00:00Z', '2026-12-16'],
    ['Thursday after the cutoff', '2026-12-17T20:00:00Z', '2026-12-21'],
    ['Friday before the cutoff', '2026-12-18T12:00:00Z', '2026-12-21'],
    ['Friday after the cutoff', '2026-12-18T19:30:00Z', '2026-12-22'],
    ['Saturday', '2026-12-19T12:00:00Z', '2026-12-22'],
    ['Sunday', '2026-12-20T23:00:00Z', '2026-12-22'],
    ['summer, before the cutoff', '2026-07-14T17:59:00Z', '2026-07-15'],
    ['summer, after the cutoff', '2026-07-14T18:00:00Z', '2026-07-16'],
  ])('%s', (_label, submitted, announced) => {
    expect(expectedAnnouncementDate(submitted)).toBe(announced);
  });

  // Real records from arXiv's OAI-PMH interface, read on December 25, 2026.
  it.each([
    ['2612.35596', '2026-12-21T19:00:01Z', '2026-12-23'],
    ['2612.37742', '2026-12-22T18:59:07Z', '2026-12-23'],
    ['2612.29695', '2026-12-17T21:35:04Z', '2026-12-21'],
    ['2612.30801', '2026-12-18T13:57:37Z', '2026-12-21'],
    ['2612.31648', '2026-12-18T21:07:18Z', '2026-12-22'],
    ['2612.32420', '2026-12-19T17:20:21Z', '2026-12-22'],
    ['2612.33747', '2026-12-20T23:39:19Z', '2026-12-22'],
    ['2612.34306', '2026-12-21T08:42:06Z', '2026-12-22'],
    ['2612.41297', '2026-12-24T17:31:00Z', '2026-12-25'],
  ])('agrees with the datestamp of %s', (_id, submitted, datestamp) => {
    expect(expectedAnnouncementDate(submitted)).toBe(datestamp);
  });

  it('is earlier than the datestamp after a holiday or a moderation hold', () => {
    // Thanksgiving moved the first batch to Monday. The second paper was held.
    expect(expectedAnnouncementDate('2026-11-26T11:49:24Z') < '2026-11-30').toBe(true);
    expect(expectedAnnouncementDate('2026-12-11T00:01:54Z') < '2026-12-17').toBe(true);
  });

  it('returns null for a missing date', () => {
    expect(expectedAnnouncementDate('')).toBeNull();
  });
});

describe('announcementDaysSince', () => {
  it('counts announcement days, so a weekend is no gap', () => {
    expect(announcementDaysSince('2026-12-18', '2026-12-21')).toBe(1);
    expect(announcementDaysSince('2026-12-17', '2026-12-23')).toBe(4);
    expect(announcementDaysSince('2026-12-23', '2026-12-23')).toBe(0);
  });
});
