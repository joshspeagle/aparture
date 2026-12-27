# Contributing

Bug reports and pull requests are welcome [on GitHub](https://github.com/joshspeagle/aparture/issues). `CLAUDE.md` describes the code for people and coding agents, and `POSITIONING.md` says what Aparture is for and how its texts are written.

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

## The documentation

```bash
cd docs && npm ci && cd ..
npm run docs:dev      # shows the site while you edit it
npm run docs:build    # also finds links to missing pages
```

- **Diagrams:** The files in `docs/.vitepress/theme/figures/` draw the diagrams. Some take their numbers from the example briefing, and the one on costs takes them from the prices in `utils/models.js`. The words in the others, such as the memory folder's table, need an edit when the code changes.
- **Example briefing:** `docs/example/` holds the run and the memory folder behind it, with invented papers. After a change there, or in the skill's page template, build the page again:

  ```bash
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
