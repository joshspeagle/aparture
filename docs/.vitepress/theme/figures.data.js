// Draws every figure when the site is built.

import { drawFigures } from './figures/index.js';

export default {
  watch: ['./figures/*.js', '../../example/**', '../../../utils/models.js'],
  load: () => drawFigures(),
};
