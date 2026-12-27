<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/joshspeagle/aparture/main/docs/public/logo-dark.svg">
    <img src="https://raw.githubusercontent.com/joshspeagle/aparture/main/docs/public/logo-light.svg" alt="Aparture: bringing the arXiv into focus" width="420">
  </picture>
</h1>

<p align="center">
  <a href="https://github.com/joshspeagle/aparture/actions/workflows/ci.yml"><img src="https://github.com/joshspeagle/aparture/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://joshspeagle.github.io/aparture/"><img src="https://github.com/joshspeagle/aparture/actions/workflows/deploy-docs.yml/badge.svg?branch=main" alt="Docs"></a>
  <a href="https://github.com/joshspeagle/aparture/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT"></a>
  <a href="https://github.com/joshspeagle/aparture/blob/main/package.json"><img src="https://img.shields.io/badge/Node.js-22%2B-339933.svg" alt="Node.js 22+"></a>
  <a href="https://github.com/joshspeagle/aparture/blob/main/.claude/skills/aparture/SKILL.md"><img src="https://img.shields.io/badge/Python-3.10%2B-3776ab.svg" alt="Python 3.10+"></a>
</p>

Aparture uses your memory of your own research and reading to find the day's most relevant arXiv papers and write a good briefing about them.

You describe your work in a few paragraphs. Each run grades every new paper in your arXiv categories against that text, reads the best ones in full, and writes one page that explains them. You can star or skip papers on that page and add notes. Aparture saves these reactions with your profile and your past runs in a folder of plain files, and the next run starts from that folder.

<p align="center">
  <a href="https://joshspeagle.github.io/aparture/">Documentation</a> ·
  <a href="https://joshspeagle.github.io/aparture/example-briefing.html">Example briefing</a> ·
  <a href="https://joshspeagle.github.io/aparture/start/skill.html">Start with the skill</a> ·
  <a href="https://joshspeagle.github.io/aparture/start/app.html">Start with the app</a> ·
  <a href="https://joshspeagle.github.io/aparture/start/keys.html">Providers and costs</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

<p align="center">
  <a href="https://joshspeagle.github.io/aparture/example-briefing.html">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/joshspeagle/aparture/main/docs/public/shots/briefing-dark.png">
      <img src="https://raw.githubusercontent.com/joshspeagle/aparture/main/docs/public/shots/briefing-light.png" alt="The top of an example briefing. The headline says that dividing by the detection probability removes a 0.28 dex bias in galaxy masses. Three paragraphs follow, and the last one names the paper to read." width="720">
    </picture>
  </a>
</p>

<p align="center"><em>The top of an <a href="https://joshspeagle.github.io/aparture/example-briefing.html">example briefing</a>. Its papers, authors, and numbers are invented.</em></p>

## Start with the skill

The skill is a folder of instructions and scripts in the open [Agent Skills format](https://agentskills.io). It runs inside an AI product that you already use, such as Claude Code, Codex, Cursor, Gemini CLI, or GitHub Copilot. The product's model does the work under your plan there, so you need no API key. The scripts need Python 3.10 or later and access to `arxiv.org` and `oaipmh.arxiv.org`.

```bash
git clone https://github.com/joshspeagle/aparture.git
cd aparture
```

Start your product in this folder and ask for "my arXiv briefing". [Start with the skill](https://joshspeagle.github.io/aparture/start/skill.html) has the details for each product and for chat apps.

## Start with the app

The app runs in your browser, on your own computer. You choose a model for each step, from Anthropic, Google, OpenAI, OpenRouter, xAI, or a [local model](https://joshspeagle.github.io/aparture/start/own-server.html) on Ollama, LM Studio, or vLLM. It needs Node.js 22.22.2+ (or 24.15.0+, or 26+).

```bash
git clone https://github.com/joshspeagle/aparture.git
cd aparture
npm install
cp .env.local.example .env.local   # then set a password and a model
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). [Start with the app](https://joshspeagle.github.io/aparture/start/app.html) leads you to the first briefing, and [Providers, keys, and costs](https://joshspeagle.github.io/aparture/start/keys.html) compares what a run costs. You can also start runs from the [command line](https://joshspeagle.github.io/aparture/reference/command-line.html), for example on a schedule.

## Repository layout

| Path                       | Contents                                                                                      |
| -------------------------- | --------------------------------------------------------------------------------------------- |
| `.claude/skills/aparture/` | Self-contained Agent Skill, rules, page template, shared podcast texts, and Python scripts    |
| `bin/`                     | Command-line entry point (`aparture.mjs`) for `choose` and `brief` runs                       |
| `lib/`                     | Daily run pipeline, memory folder helpers, arXiv ingestion, LLM dispatcher, and podcast logic |
| `components/`              | React views for Daily briefing, Profile, Settings, podcast controls, and shared UI primitives |
| `pages/api/`               | Next.js API routes for runs, memory, arXiv proxies, provider probes, and podcasts             |
| `prompts/`                 | Prompt templates used by the web app and command line                                         |
| `docs/`                    | VitePress documentation site and the example briefing                                         |
| `tests/`                   | Vitest suites (unit, component, integration) and pytest suites for the agent skill            |

## Documentation

The full documentation is at [joshspeagle.github.io/aparture](https://joshspeagle.github.io/aparture/). To work on the code, start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License and credits

Aparture is released under the [MIT License](LICENSE). It was built in collaboration with Claude.

Thank you to arXiv for use of its open access interoperability. This product was not reviewed or approved by, nor does it necessarily express or reflect the policies or opinions of, arXiv.
