// Every figure of the documentation, by name, as SVG. `wide` is for the page's
// full width, and `narrow` for a phone. One with
// `scrolls` keeps its columns on a phone and scrolls sideways.

import { calendarFigure } from './calendar.js';
import { costFigure } from './cost.js';
import { dayFigure } from './day.js';
import { readExample } from './example.js';
import { gradesFigure } from './grades.js';
import { loopFigure } from './loop.js';
import { memoryFigure } from './memory.js';
import { podcastFigure } from './podcast.js';
import { reactionsFigure } from './reactions.js';
import { stepsFigure } from './steps.js';

const both = (draw) => ({ wide: draw(true), narrow: draw(false) });

export function drawFigures() {
  const example = readExample();
  return {
    day: both((isWide) => dayFigure(example, isWide)),
    loop: both(loopFigure),
    steps: both((isWide) => stepsFigure(example, isWide)),
    grades: both((isWide) => gradesFigure(example, isWide)),
    calendar: { ...both(calendarFigure), scrolls: true },
    memory: { ...both(memoryFigure), scrolls: true },
    reactions: both((isWide) => reactionsFigure(example, isWide)),
    cost: both(costFigure),
    podcast: both(podcastFigure),
  };
}
