<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/public/logo-dark.svg">
    <img src="docs/public/logo-light.svg" alt="Aparture: bringing the arXiv into focus" width="420">
  </picture>
</h1>

Aparture uses your memory of your own research and reading to find the day's most relevant arXiv papers and write a good briefing about them.

You describe your work in a few paragraphs. Each run grades every new paper in your arXiv categories against that text, reads the best ones in full, and writes one page that explains them. You can star or skip papers on that page and add notes. Aparture saves these reactions with your profile and your past runs in a folder of plain files, and the next run starts from that folder.

<a href="https://joshspeagle.github.io/aparture/example-briefing.html">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/public/shots/briefing-dark.png">
    <img src="docs/public/shots/briefing-light.png" alt="The top of an example briefing. The headline says that dividing by the detection probability removes a 0.28 dex bias in galaxy masses. Three paragraphs follow, and the last one names the paper to read." width="720">
  </picture>
</a>

The top of an [example briefing](https://joshspeagle.github.io/aparture/example-briefing.html). Its papers, authors, and numbers are invented.

## Start with the skill

An agent skill is a folder of instructions and scripts for a model. This one runs inside Claude Code or another product that accepts skills, under your subscription, and needs no API key. It needs Python 3.10 or later and access to `arxiv.org` and `oaipmh.arxiv.org`.

```bash
git clone https://github.com/joshspeagle/aparture.git
cd aparture
claude
```

Then type `my arXiv briefing`. The page [Start with the skill](https://joshspeagle.github.io/aparture/start/skill) covers the Claude app and other products.

## Start with the app

The app runs in your browser, on your own computer. You choose the models, from Anthropic, Google, OpenAI, xAI, OpenRouter, or your own server, and pay the provider for each run. It needs Node.js 22 or later.

```bash
git clone https://github.com/joshspeagle/aparture.git
cd aparture
npm install
cp .env.local.example .env.local   # then set a password and add a key
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The page [Start with the app](https://joshspeagle.github.io/aparture/start/app) leads you to the first briefing, and [API keys and costs](https://joshspeagle.github.io/aparture/start/keys) shows what a run costs. `node bin/aparture.mjs brief` does the same run [from the command line or on a schedule](https://joshspeagle.github.io/aparture/details/command-line).

## What has been tried

The skill has run from start to finish on two real arXiv days, with Claude in a cloud session. The app's new version, from December 2026, passes its automated tests. It has not yet run with a real model.

## Documentation

The documentation is at [joshspeagle.github.io/aparture](https://joshspeagle.github.io/aparture/). [CONTRIBUTING.md](CONTRIBUTING.md) covers the tests and the documentation's figures.

## License and credits

Aparture is released under the MIT License. It was built in collaboration with Claude.

Thank you to arXiv for use of its open access interoperability. This product was not reviewed or approved by, nor does it necessarily express or reflect the policies or opinions of, arXiv.
