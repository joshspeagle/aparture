import path from 'node:path';
import { defineConfig } from 'vitepress';

import { writeRedirects } from './redirects.mjs';

const sidebar = [
  {
    text: 'Start',
    items: [
      { text: 'Start with the skill', link: '/start/skill' },
      { text: 'Start with the app', link: '/start/app' },
      { text: 'Providers, keys, and costs', link: '/start/keys' },
      { text: 'Local models and your own server', link: '/start/own-server' },
    ],
  },
  {
    text: 'Use',
    items: [
      { text: 'Read a briefing and react to it', link: '/use/briefing' },
      { text: 'Profile, rules, and categories', link: '/use/profile' },
      { text: 'The memory folder', link: '/use/memory' },
      { text: 'Make a podcast', link: '/use/podcast' },
      { text: 'Voice an episode in the app', link: '/use/episodes' },
    ],
  },
  {
    text: 'How it works',
    items: [
      { text: 'How a run works', link: '/concepts/run' },
      { text: 'Which papers a run covers', link: '/concepts/papers' },
    ],
  },
  {
    text: 'Reference',
    items: [
      { text: 'Settings', link: '/reference/settings' },
      { text: 'Models for each step', link: '/reference/models' },
      { text: 'Command line and schedule', link: '/reference/command-line' },
      { text: 'Environment variables', link: '/reference/environment' },
      { text: "Change Aparture's instructions", link: '/reference/prompts' },
      { text: 'Troubleshooting', link: '/reference/troubleshooting' },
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

    // The same groups as in the sidebar, so the menu of a phone reaches every
    // page, also from the home page, which has no sidebar.
    nav: sidebar.map(({ text, items }) => ({
      text,
      items,
      activeMatch: `^${path.posix.dirname(items[0].link)}/`,
    })),

    sidebar,

    socialLinks: [{ icon: 'github', link: 'https://github.com/joshspeagle/aparture' }],

    footer: {
      message:
        'Released under the MIT License. Thank you to arXiv for use of its open access interoperability. This product was not reviewed or approved by, nor does it necessarily express or reflect the policies or opinions of, arXiv.',
      copyright: 'Copyright © 2025–2026 Josh Speagle',
    },

    search: {
      provider: 'local',
    },
  },
});
