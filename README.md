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

The skill is a folder of instructions and scripts in the open [Agent Skills format](https://agentskills.io). It runs inside an AI product that you already use, such as Claude Code, Codex, Cursor, Gemini CLI, or GitHub Copilot. The product's model does the work under your plan there, so you need no API key. The scripts need Python 3.10 or later and access to `arxiv.org` and `oaipmh.arxiv.org`.

```bash
git clone https://github.com/joshspeagle/aparture.git
cd aparture
```

Start your product in this folder and ask for "my arXiv briefing". [Start with the skill](https://joshspeagle.github.io/aparture/start/skill) has the details for each product and for chat apps.

## Start with the app

The app runs in your browser, on your own computer. You choose a model for each step, from Anthropic, Google, OpenAI, OpenRouter, xAI, or a [local model](https://joshspeagle.github.io/aparture/start/own-server) on Ollama, LM Studio, or vLLM. It needs Node.js 22 or later.

```bash
git clone https://github.com/joshspeagle/aparture.git
cd aparture
npm install
cp .env.local.example .env.local   # then set a password and a model
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). [Start with the app](https://joshspeagle.github.io/aparture/start/app) leads you to the first briefing, and [Providers, keys, and costs](https://joshspeagle.github.io/aparture/start/keys) compares what a run costs. You can also start runs from the [command line](https://joshspeagle.github.io/aparture/reference/command-line), for example on a schedule.

## Documentation

The full documentation is at [joshspeagle.github.io/aparture](https://joshspeagle.github.io/aparture/). To work on the code, start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License and credits

Aparture is released under the MIT License. It was built in collaboration with Claude.

Thank you to arXiv for use of its open access interoperability. This product was not reviewed or approved by, nor does it necessarily express or reflect the policies or opinions of, arXiv.
