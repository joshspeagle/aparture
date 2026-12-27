// The theme of the documentation: VitePress's default with Aparture's colors and
// type (custom.css), its figures, and pictures that follow the reader's theme.

import DefaultTheme from 'vitepress/theme';
import '@fontsource-variable/source-serif-4/wght.css';
import Layout from './Layout.vue';
import Fig from './components/Fig.vue';
import HomeHero from './components/HomeHero.vue';
import Shot from './components/Shot.vue';
import './figures.css';
import './custom.css'; // Last, because its rules for print replace the figures' colors.

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) {
    app.component('Fig', Fig);
    app.component('HomeHero', HomeHero);
    app.component('Shot', Shot);
  },
};
