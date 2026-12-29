# Contributing

Bug reports and pull requests are welcome [on GitHub](https://github.com/joshspeagle/aparture/issues). `AGENTS.md` describes the code for people and coding agents, and `POSITIONING.md` says what Aparture is for and how its texts are written.

## Checks

You need Node.js 22 or later, and Python 3.10 or later with `pytest` for the skill's tests.

```bash
npm ci
npm run lint
npm run format                    # npm run format:fix writes the changes
npm test
npm run build
python3 -m pytest tests/skill
```

The tests send nothing to a model or to arXiv. GitHub runs the same checks on every pull request.

On ARM computers, `npm test` can fail with `Cannot find module '@rolldown/binding-…'` because of [a bug in npm](https://github.com/npm/cli/issues/4828). Install the package that the message names, for example with `npm install --no-save @rolldown/binding-linux-arm64-gnu`.

## Prompts and limits

[Change Aparture's instructions](https://joshspeagle.github.io/aparture/reference/prompts) lists the files behind each step of a run. These rules hold for a change to them:

- **Slots:** A name in double braces, such as `{{papers}}`, is a place that the app fills. Text that comes from a paper cannot fill another slot.
- **Papers:** Each paper stands in a `<paper>` element, and the app escapes these tags inside titles and texts. The prompts tell the model to ignore instructions in a paper.
- **The form of a reply:** Most calls send a JSON schema that fixes it. The schemas are in the code beside each call, so a new field needs a change in both places.
- **Fixed limits:** `lib/daily/choose.js` holds the least Fit for the ranking (3) and for a full read (5), and the size of the ranking (60 papers). `lib/daily/fetchNew.js` holds the 90 days in which a screened paper does not return, and `lib/daily/read.js` the longest text of a paper (300,000 characters).
- **Debugging a run:** `node bin/aparture.mjs brief --spacing-ms N` changes the time between requests to `arxiv.org`, which is 15 seconds by default.

## The documentation

```bash
cd docs && npm ci && cd ..
npm run docs:dev      # shows the site while you edit it
npm run docs:build    # also finds links to missing pages
```

- **Diagrams:** The files in `docs/.vitepress/theme/figures/` draw the diagrams. Some take their numbers from the example briefing, and the one on costs takes them from the prices in `utils/models.js`. The words in the others, such as the memory folder's table, need an edit when the code changes.
- **Providers and products:** Write for a user of any provider, of a local model, and of any product that reads skills. Put steps that differ side by side, and check each against that product's own documentation.
- **Example briefing:** `docs/example/` holds the run and the memory folder behind it, with invented papers. After a change there, or in the skill's page template, build the page again. When you changed a text of the briefing, `check` first asks for the short check in `rules/checking.md`:

  ```bash
  python3 .claude/skills/aparture/scripts/aparture.py check --run docs/example/run --memory docs/example/memory
  python3 .claude/skills/aparture/scripts/aparture.py build --run docs/example/run --memory docs/example/memory
  mv docs/example/run/aparture-2026-12-17.html docs/public/example-briefing.html
  ```

- **Pictures:** Each picture in `docs/public/shots/` exists in light and dark, at twice its size on the page. To take new ones of the app, start it with a copy of the example's memory folder, in a window 1120 pixels wide:

  ```bash
  cp -r docs/example/memory /tmp/example-memory
  APARTURE_MEMORY_DIR=/tmp/example-memory npm run dev
  ```

- **Old addresses:** When a page moves, add its old address to `docs/.vitepress/redirects.mjs`.

Never put your own profile, reactions, or briefings into the documentation.
