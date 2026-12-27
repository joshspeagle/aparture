import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Local-runtime directories that live in the working tree but should NEVER
// be watched (dev) or traced (build). They contain generated state, browser
// profiles, the VitePress site, and test fixtures — none of which the Next
// app needs to compile or serve. Without these excludes Turbopack/webpack's
// file watcher holds metadata for ~1 GB of irrelevant files (a browser
// profile under temp/ alone can pass 240 MB) which blows dev memory past 3 GB.
const EXCLUDED_DIRS = [
  'reports',
  'temp',
  'aparture-memory',
  'docs',
  'tests',
  '.next',
  '.vercel',
  '.husky',
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,

  // The app renders no next/image components, so turn off the on-demand
  // image optimizer (/_next/image) rather than leave an unused endpoint,
  // historically a frequent source of Next.js security advisories, exposed.
  images: { unoptimized: true },

  // Next 16.3+ appends a managed "agent rules" block to CLAUDE.md whenever
  // `next dev` runs under an AI coding agent. CLAUDE.md here is curated by
  // hand, so keep the dev server from editing it.
  agentRules: false,

  // Anchor Turbopack to the repo root explicitly. Without this Next walks
  // up looking for a workspace lockfile and may pick the wrong ancestor
  // (the warning we saw when /mnt/c/Users/joshs/package.json was present).
  turbopack: {
    root: __dirname,
  },

  // With proxy.js in place Next buffers each request body for it and cuts the
  // body off at 10 MB. Allow as much as the largest route limit (the podcast's
  // routes and the claims check).
  experimental: {
    proxyClientMaxBodySize: '21mb',
    // Since 16.5, `next dev` also adds a block on upgrades to CLAUDE.md. This
    // setting stops it, and Next's notices of security upgrades with it.
    // Dependabot and the `npm audit` step of the CI report those here.
    agentUpgrade: false,
  },

  // Production build: tell the file tracer that serverless functions don't
  // need anything from these directories. Cuts both build time and the size
  // of the Vercel deployment.
  outputFileTracingExcludes: {
    '*': EXCLUDED_DIRS.map((d) => `${d}/**/*`),
  },

  // API routes load prompt templates via fs.readFile at request time. The
  // tracer usually catches these but we force-include the directory to be
  // safe across all routes that touch it (check-briefing and the podcast's).
  // The podcast's shared text is in the agent skill's folder, and so is the
  // page of a briefing.
  outputFileTracingIncludes: {
    '/api/**': ['./prompts/**/*', './.claude/skills/aparture/{page,podcast,rules}/*'],
  },

  // Webpack dev mode (`next dev --webpack`): exclude these directories from
  // the file watcher entirely. Without this webpack tracks every file in
  // reports/legacy/ (713 MB) and the browser profiles under temp/ (244 MB).
  //
  // Next.js's default `watchOptions.ignored` is a RegExp that already covers
  // `node_modules` and `.next`. We replace it wholesale with a string-array
  // glob list (webpack rejects mixed types) that includes the same defaults
  // plus our heavy local-runtime directories.
  webpack: (config) => {
    config.watchOptions = {
      ...config.watchOptions,
      ignored: [
        '**/node_modules/**',
        '**/.next/**',
        '**/.git/**',
        ...EXCLUDED_DIRS.map((d) => `**/${d}/**`),
      ],
    };
    return config;
  },
};

export default nextConfig;
