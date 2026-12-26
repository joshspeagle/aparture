<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/public/logo-dark.svg">
    <img src="docs/public/logo-light.svg" alt="Aparture: bringing the arXiv into focus" width="420">
  </picture>
</h1>

Aparture exists so a researcher can stop skimming the arXiv without worrying about missing relevant papers. You describe your research in plain English. Each run filters the day's papers against that description, reads the strongest matches in full, and writes a single briefing that connects them. Every citation is verified against the input papers before the briefing renders because fabricated references undermine trust in automated synthesis. When the pipeline misjudges a paper, you record feedback, and Aparture proposes an edit to your profile that you can accept or reject. You can run Aparture either as a local web application (`npm run dev`, using your own provider API keys in `.env.local`) or as an agent skill inside a product such as Claude Code, using your existing subscription.

![Aparture renders a daily briefing with an executive summary, thematic synthesis, and claim-checked paper cards.](docs/public/screenshots/briefing-hero.png)

_Aparture renders a daily briefing with an executive summary, thematic synthesis, and claim-checked paper cards._

## Quickstart

### Local web application

```bash
git clone https://github.com/joshspeagle/aparture.git
cd aparture
npm install
cp .env.local.example .env.local   # then add your key
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser. Follow the [Getting Started guide](https://joshspeagle.github.io/aparture/getting-started/install) for a complete walkthrough.

### Agent skill

The skill in `.claude/skills/aparture/` needs Python 3.10 or later, access to `arxiv.org` and `oaipmh.arxiv.org`, and no API key or `npm ci`. Clone the repository, open it in Claude Code, and ask for `"my arXiv briefing"`. Other products that accept skills take a ZIP file of that folder.

The skill keeps a folder of plain files with your profile, the papers it screened, its notes, and your reactions. Each run starts from that folder, screens every new paper, reads the best ones in full, and writes one page. See [Running as an agent skill](https://joshspeagle.github.io/aparture/add-ons/agent-skill) for setup and for what has been tried so far.

> **ARM64 platforms (Apple Silicon, Linux ARM, Windows ARM):** `npm install` completes normally, but `npm test` may fail with `Cannot find module '@rolldown/binding-*'` because of an npm optional-dependency bug. Run `npm install --no-save @rolldown/binding-<your-platform>` to install the missing binary, and see the [troubleshooting guide for rolldown bindings](https://joshspeagle.github.io/aparture/reference/troubleshooting#npm-install-failures) for platform-specific package names.

## Documentation

The complete documentation is published at [joshspeagle.github.io/aparture](https://joshspeagle.github.io/aparture/):

- **[Get Started](https://joshspeagle.github.io/aparture/getting-started/install):** Installation, API keys, and setup verification.
- **[Using Aparture](https://joshspeagle.github.io/aparture/using/first-briefing):** Running your first briefing, reading briefings, recording feedback, and writing a profile.
- **[Agent Skill & Add-ons](https://joshspeagle.github.io/aparture/add-ons/agent-skill):** Writing briefings inside Claude Code or a similar product, running single steps from the command line, and turning a web application briefing into a two-host podcast.
- **[Under the Hood](https://joshspeagle.github.io/aparture/concepts/pipeline):** Pipeline stages, model slots, and briefing anatomy.
- **[Reference](https://joshspeagle.github.io/aparture/reference/environment):** Environment variables, prompt templates, and troubleshooting.

## License

Aparture is released under the MIT License.

## Acknowledgements

Aparture was built in collaboration with Claude.

---

**Note:** Aparture was originally built to help the author (Josh Speagle) manage daily paper monitoring across `cs`, `stat`, and `astro-ph`, and it remains optimized for individual researcher workflows.
