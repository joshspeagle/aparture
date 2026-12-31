# Figures

Make a figure when it teaches something faster than a sentence does. The day's first paper needs one, and each other theme should have one in view. More can go in the "How it works" layer. The page draws none by itself.

## Choosing

| When                                            | Try                                                              |
| ----------------------------------------------- | ---------------------------------------------------------------- |
| the mechanism is the contribution               | a drawing that shows it at work, with the paper's own quantities |
| the result depends on one quantity              | a control for that quantity, computed with the paper's formula   |
| an algorithm behaves differently in two regimes | a small simulation that runs on the page                         |
| versions trade one goal against another         | one point for each version, on the two goals                     |
| results disagree                                | an interval for each result on one axis                          |
| the scale is unfamiliar                         | the object beside something the reader knows, drawn to scale     |

Skip a figure that would only repeat a number from the text, and any chart of the briefing's own grades. Try a form that suits this paper in place of one that you used yesterday, and keep the forms that the reader liked. The learned rules and reactions say which.

## Rules

- **One idea for each figure.** The title states it as a sentence that is true of every point shown.
- **The paragraph before it says how to read it:** what a mark is, what the axes are, and what to look at. A control needs a sentence that says what moving it does.
- **The caption stands alone,** in full sentences. It says what a mark is and where the values come from: the paper's data ("from Table 2"), its formula, a simulation made for the page, or a schematic with invented numbers.
- **Values come from the paper** or are computed from its formula. Check a few of them by hand.
- **Keep a control inside the range where the formula holds,** and start it where the point is visible.
- **The method in question gets the strongest color.** Baselines are `var(--mute)`. Label lines and points directly. A label takes the color of its line when the `<text>` element has exactly `fill="var(--c1)"`, `fill="var(--c2)"` or `fill="var(--c3)"`, and the page draws it in a shade that is easy to read. The label of a baseline takes `class="mute"`. Color no label with `style` or a `<tspan>`, because the page doesn't adjust those.
- **It has to read at 360 pixels wide and at 660, in light and dark.** Use the page's colors: `var(--ink)`, `var(--mute)`, `var(--line)`, `var(--surface)`, and for data `var(--c1)`, `var(--c2)`, `var(--c3)` in that order. Text is 14 pixels or larger. With Node, `check` draws each figure in SVG in a frame 320 pixels wide, the room that it has on such a phone, and at 660, with every slider at both ends. It refuses a label that leaves the frame, and names labels that seem to overlap and the figures that it could not draw. It estimates the width of text and leaves out turned labels, so look at a picture of the page too if you can.
- **Nothing is loaded from other sites.** `build` refuses their addresses. Inline SVG, HTML, CSS and a short script are enough.
- **Nothing moves by itself.** Every control has a label, and a slider gets `aria-valuetext` when its number has no meaning alone.

## How to add one

Put each figure in `RUN/visuals.html` inside an element with an `id` that starts with `v-`. Draw at the element's real width, so that text keeps its size on a phone:

```html
<div id="v-shrink">
  <svg
    id="v-shrink-svg"
    height="200"
    width="100%"
    role="img"
    aria-label="The estimate moves toward the prior mean as the noise grows."
  ></svg>
  <label
    >Noise in the measurement<input
      type="range"
      id="v-shrink-s"
      min="0.1"
      max="3"
      step="0.1"
      value="1"
  /></label>
  <script>
    {
      const svg = document.getElementById('v-shrink-svg'),
        s = document.getElementById('v-shrink-s');
      const draw = () => {
        const W = svg.clientWidth || 360,
          weight = 1 / (1 + s.value ** 2),
          x = 20 + weight * (W - 40);
        svg.setAttribute('viewBox', `0 0 ${W} 200`);
        svg.innerHTML =
          `<line x1="20" x2="${W - 20}" y1="120" y2="120" stroke="var(--line)"/>` +
          `<circle cx="${x}" cy="120" r="6" fill="var(--c1)"/><text x="${x}" y="100" font-size="14" text-anchor="middle">Estimate</text>` +
          `<text x="20" y="150" font-size="14" class="mute">Prior mean</text><text x="${W - 20}" y="150" font-size="14" text-anchor="end" class="mute">Measurement</text>`;
      };
      s.addEventListener('input', draw);
      const watch = new ResizeObserver(draw);
      watch.observe(svg);
      draw();
    }
  </script>
</div>
```

List it in `briefing.json`, and put `[[v-shrink]]` in a paragraph of its own where the figure belongs:

```json
"visuals": [{ "id": "v-shrink", "title": "Noisy measurements are pulled toward the prior", "note": "The dot is the posterior mean for a normal prior with unit variance, computed from the standard formula." }]
```

Keep a script inside its own element, in braces. Its names, and every `id` and `class` in the figure, start with the figure's id, because the page has names of its own.

## Figures from the paper

`"figure": { "id": "S3.F2", "caption": "your words" }` in a paper's entry adds a figure of the paper, with an `id` from `RUN/text/ID.json`. Place it with `[[S3.F2]]` in a paragraph of its own, in that paper's `text`, `more` or notes. The build step puts the image on the page when the paper's license allows it (Creative Commons or public domain), and links to it otherwise. For a paper that you read in a browser, add its `label`, such as "Figure 3". The page then links to it.

## Changing the page itself

When the reader wants a different page, copy `template.html` into the memory folder, change the copy, and add `"pageTemplate": "my-page.html"` to `config.json`. The build step uses that copy, and an update of the skill leaves it alone.
