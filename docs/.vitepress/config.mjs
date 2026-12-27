import { defineConfig } from 'vitepress';

import { writeRedirects } from './redirects.mjs';

const sidebar = [
  {
    text: 'Start',
    items: [
      { text: 'Start with the skill', link: '/start/skill' },
      { text: 'Start with the app', link: '/start/app' },
      { text: 'API keys and costs', link: '/start/keys' },
      { text: 'Your own model server', link: '/start/own-server' },
    ],
  },
  {
    text: 'Use',
    items: [
      { text: 'Read a briefing and react to it', link: '/use/briefing' },
      { text: 'Write your profile and rules', link: '/use/profile' },
      { text: 'The memory folder', link: '/use/memory' },
      { text: 'Make a podcast', link: '/use/podcast' },
    ],
  },
  {
    text: 'Details',
    items: [
      { text: 'How a run works', link: '/details/run' },
      { text: 'Which papers a run covers', link: '/details/papers' },
      { text: 'Settings and models', link: '/details/settings' },
      { text: 'Episodes voiced in the app', link: '/details/episodes' },
      { text: 'Command line and schedule', link: '/details/command-line' },
      { text: "Change Aparture's instructions", link: '/details/prompts' },
      { text: 'Environment variables', link: '/details/environment' },
      { text: 'Troubleshooting', link: '/details/troubleshooting' },
    ],
  },
];

// GitHub Pages deployment base path (set to '/' for custom domain)
const base = '/aparture/';

export default defineConfig({
  title: 'Aparture',
  description:
    "Aparture uses your memory of your own research and reading to find the day's most relevant arXiv papers and write a good briefing about them.",

  base,

  // Tab icons and the preview card for shared links. VitePress does not
  // prepend `base` to head tags, so the icon paths add it.
  head: [
    ['link', { rel: 'icon', href: `${base}favicon.ico`, sizes: '32x32' }],
    ['link', { rel: 'icon', href: `${base}icon.svg`, type: 'image/svg+xml' }],
    ['meta', { property: 'og:title', content: 'Aparture' }],
    ['meta', { property: 'og:description', content: 'Bringing the arXiv into focus' }],
    [
      'meta',
      {
        property: 'og:image',
        content: 'https://joshspeagle.github.io/aparture/social-card.png',
      },
    ],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
  ],

  // Enable dark mode toggle
  appearance: 'dark',

  // superpowers/ is local to one computer, and example/ holds the files of the
  // example briefing.
  srcExclude: ['superpowers/**', 'node_modules/**', 'example/**'],

  ignoreDeadLinks: [
    // Ignore localhost URLs (examples in documentation)
    /^https?:\/\/localhost/,
  ],

  // The addresses that pages had before December 2026 lead to the new ones.
  buildEnd: ({ outDir }) => writeRedirects(outDir, base),

  themeConfig: {
    // theme/Layout.vue draws the logo and the name in its place.
    siteTitle: false,

    nav: [
      { text: 'Start', link: '/start/skill', activeMatch: '^/start/' },
      { text: 'Use', link: '/use/briefing', activeMatch: '^/use/' },
      { text: 'Details', link: '/details/run', activeMatch: '^/details/' },
    ],

    sidebar,

    socialLinks: [{ icon: 'github', link: 'https://github.com/joshspeagle/aparture' }],

    footer: {
      message: 'Released under the MIT License.',
      copyright: 'Copyright © 2025–2026 Josh Speagle. Created in collaboration with Claude.',
    },

    search: {
      provider: 'local',
    },
  },
});
