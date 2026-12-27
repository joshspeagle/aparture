// Draws every figure when the site is built.

import { drawFigures } from './figures/index.js';

export default {
  watch: [
    './figures/*.js',
    '../../example/**',
    '../../public/icon.svg',
    '../../../utils/models.js',
    '../../../lib/analyzer/costEstimate.js',
  ],
  load: () => drawFigures(),
};
