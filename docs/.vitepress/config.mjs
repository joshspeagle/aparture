import { defineConfig } from 'vitepress';

const guideSidebar = [
  {
    text: 'Using Aparture',
    items: [
      { text: 'Your first briefing', link: '/using/first-briefing' },
      { text: 'Reading a briefing', link: '/using/reading-a-briefing' },
      { text: 'Giving feedback', link: '/using/giving-feedback' },
      { text: 'Feedback in practice', link: '/using/feedback-in-practice' },
      { text: 'Writing a good profile', link: '/using/writing-a-profile' },
      { text: 'Refining over time', link: '/using/refining-over-time' },
      { text: 'Review gates', link: '/using/review-gates' },
      { text: 'Tuning the pipeline', link: '/using/tuning-the-pipeline' },
    ],
  },
  {
    text: 'Add-ons',
    items: [
      { text: 'Running as an agent skill', link: '/add-ons/agent-skill' },
      { text: 'Generating a podcast', link: '/add-ons/podcast' },
      { text: 'The headless runner', link: '/add-ons/headless-runner' },
    ],
  },
];

// GitHub Pages deployment base path (set to '/' for custom domain)
const base = '/aparture/';

export default defineConfig({
  title: 'Aparture',
  description:
    "Aparture reads the day's arXiv against a research profile you write and produces one briefing, with every citation checked against the papers it was given.",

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

  // Exclude gitignored local-only working directories from the build
  srcExclude: ['superpowers/**', 'node_modules/**'],

  ignoreDeadLinks: [
    // Ignore localhost URLs (examples in documentation)
    /^https?:\/\/localhost/,
  ],

  themeConfig: {
    // Styled "Aparture" (with red "ar") is rendered by theme/Layout.vue via the
    // nav-bar-title-before slot. Default plain-text siteTitle is hidden.
    siteTitle: false,

    nav: [
      { text: 'Home', link: '/' },
      { text: 'Setup', link: '/getting-started/install' },
      { text: 'Guide', link: '/using/first-briefing' },
      { text: 'Under the Hood', link: '/concepts/pipeline' },
      { text: 'Reference', link: '/reference/environment' },
    ],

    sidebar: {
      '/getting-started/': [
        {
          text: 'Setup',
          items: [
            { text: 'Install', link: '/getting-started/install' },
            {
              text: 'API keys',
              link: '/getting-started/api-keys',
              collapsed: false,
              items: [
                { text: 'Anthropic', link: '/getting-started/api-keys-anthropic' },
                { text: 'Google AI', link: '/getting-started/api-keys-google' },
                { text: 'OpenAI', link: '/getting-started/api-keys-openai' },
                { text: 'xAI (Grok)', link: '/getting-started/api-keys-xai' },
                { text: 'OpenRouter', link: '/getting-started/api-keys-openrouter' },
                { text: 'Your own server', link: '/getting-started/local-models' },
              ],
            },
            { text: 'Verify your setup', link: '/getting-started/verify-setup' },
          ],
        },
      ],
      '/using/': guideSidebar,
      '/add-ons/': guideSidebar,
      '/concepts/': [
        {
          text: 'Under the Hood',
          items: [
            { text: 'Design principles', link: '/concepts/design-principles' },
            { text: 'The pipeline', link: '/concepts/pipeline' },
            { text: 'arXiv ingestion', link: '/concepts/arxiv-ingestion' },
            { text: 'Briefing anatomy', link: '/concepts/briefing-anatomy' },
            { text: 'Model selection', link: '/concepts/model-selection' },
            { text: 'arXiv categories', link: '/concepts/arxiv-categories' },
          ],
        },
      ],
      '/reference/': [
        {
          text: 'Reference',
          items: [
            { text: 'Environment variables', link: '/reference/environment' },
            { text: 'Prompt files', link: '/reference/prompts' },
            { text: 'Troubleshooting', link: '/reference/troubleshooting' },
          ],
        },
      ],
    },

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
