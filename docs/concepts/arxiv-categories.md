# arXiv categories

Your arXiv categories decide which new papers a run looks at. You choose them on the <span class="ui-action">Settings</span> page.

## What categories are

arXiv organizes preprints into a two-level taxonomy consisting of top-level archives (such as `cs`, `math`, `stat`, and `astro-ph`) and subject subcategories within each archive (such as `cs.LG` for Machine Learning). Authors assign each submission one primary subcategory and may cross-list it into additional subcategories across the same or different archives.

Every new paper of your categories is graded. A new installation has no categories. Saving a starter template on the <span class="ui-action">Profile</span> page sets those of the template when you have chosen none.

The list in <span class="ui-action">Settings</span> holds single categories, such as `stat.ME`. A whole archive, such as `stat`, is not one.

## Top-level divisions

The [complete arXiv category taxonomy](https://arxiv.org/category_taxonomy) defines more than 150 subcategories across these primary archives:

| Prefix       | Domain                 |
| ------------ | ---------------------- |
| `cs.*`       | Computer Science       |
| `math.*`     | Mathematics            |
| `stat.*`     | Statistics             |
| `astro-ph.*` | Astrophysics           |
| `physics.*`  | Physics (general)      |
| `hep-*`      | High-Energy Physics    |
| `q-bio.*`    | Quantitative Biology   |
| `econ.*`     | Economics              |
| `eess.*`     | Electrical Engineering |

Additional physics and quantitative archives (`cond-mat`, `gr-qc`, `nlin`, `nucl-ex`, `nucl-th`, `quant-ph`, and `q-fin`) follow the same `prefix.subcategory` naming convention.

## Common subcategories by field

### Computer Science (`cs.*`)

Machine learning, language, and vision subcategories:

- `cs.LG`: Machine Learning
- `cs.AI`: Artificial Intelligence
- `cs.CL`: Computation and Language (NLP)
- `cs.CV`: Computer Vision
- `cs.NE`: Neural and Evolutionary Computing

Theory and systems subcategories:

- `cs.CC`: Computational Complexity
- `cs.DS`: Data Structures and Algorithms
- `cs.LO`: Logic in Computer Science
- `cs.DC`: Distributed, Parallel, and Cluster Computing
- `cs.PL`: Programming Languages
- `cs.SE`: Software Engineering

Frequently cross-listed computer science subcategories:

- `cs.CR`: Cryptography and Security
- `cs.DB`: Databases
- `cs.HC`: Human-Computer Interaction
- `cs.IR`: Information Retrieval
- `cs.RO`: Robotics

### Statistics (`stat.*`)

- `stat.ML`: Machine Learning (frequently cross-listed with `cs.LG`)
- `stat.ME`: Methodology
- `stat.AP`: Applications
- `stat.CO`: Computation
- `stat.TH`: Theory

### Mathematics (`math.*`)

Pure mathematics subcategories:

- `math.AG`: Algebraic Geometry
- `math.NT`: Number Theory
- `math.GT`: Geometric Topology
- `math.RT`: Representation Theory
- `math.CO`: Combinatorics

Applied and probabilistic mathematics subcategories:

- `math.NA`: Numerical Analysis
- `math.OC`: Optimization and Control
- `math.PR`: Probability
- `math.ST`: Statistics Theory
- `math.DS`: Dynamical Systems
- `math.MP`: Mathematical Physics

### Astrophysics (`astro-ph.*`)

- `astro-ph.CO`: Cosmology and Nongalactic Astrophysics
- `astro-ph.GA`: Astrophysics of Galaxies
- `astro-ph.SR`: Solar and Stellar Astrophysics
- `astro-ph.EP`: Earth and Planetary Astrophysics
- `astro-ph.HE`: High Energy Astrophysical Phenomena
- `astro-ph.IM`: Instrumentation and Methods

### Physics (other)

- `physics.comp-ph`: Computational Physics
- `physics.data-an`: Data Analysis, Statistics and Probability
- `physics.optics`: Optics
- `physics.plasm-ph`: Plasma Physics
- `hep-th`: High-Energy Physics, Theory
- `hep-ph`: High-Energy Physics, Phenomenology
- `hep-ex`: High-Energy Physics, Experiment

### Quantitative Biology (`q-bio.*`)

- `q-bio.BM`: Biomolecules
- `q-bio.GN`: Genomics
- `q-bio.NC`: Neurons and Cognition
- `q-bio.QM`: Quantitative Methods

### Economics (`econ.*`)

- `econ.EM`: Econometrics
- `econ.GN`: General Economics
- `econ.TH`: Theoretical Economics

### Electrical Engineering (`eess.*`)

- `eess.IV`: Image and Video Processing
- `eess.SP`: Signal Processing
- `eess.SY`: Systems and Control

::: info Full taxonomy
The complete archive list (including `cond-mat.*`, `gr-qc`, and `quant-ph`) is documented at [arxiv.org/category_taxonomy](https://arxiv.org/category_taxonomy).
:::

## How cross-listings work

Authors routinely cross-list papers across multiple subcategories; for example, a statistical machine-learning paper filed with primary category `cs.LG` is often cross-listed in `stat.ML` and `cs.AI`, so it will be harvested whether you select `cs.LG` alone or `cs.LG` alongside `stat.ML`.

A paper that is listed in several of your categories is graded once. Include an adjacent category when relevant work sometimes appears there without a cross-listing, because grading an abstract costs little.

## Selection patterns

Category configurations fall along a spectrum from narrow subfield focus to exploratory cross-disciplinary sets and comprehensive domain coverage.

### Narrow and focused

Selecting two or three core subcategories suits a focused research agenda with limited daily reading time. For example, a researcher studying deep learning for galaxy evolution might select:

```
cs.LG
astro-ph.GA
astro-ph.CO
```

Papers that are filed only in `stat.ML` or `astro-ph.IM` are missed with this selection.

### Broad and exploratory

Selecting four to seven subcategories spanning both methodology and application domains suits interdisciplinary research. For example, a researcher following Bayesian methodology across the physical and life sciences might select:

```
stat.ME
stat.ML
astro-ph.IM
physics.data-an
q-bio.QM
```

### Domain-comprehensive

Selecting every subcategory in a discipline alongside one or two methodological archives suits researchers who want complete visibility across their home field. For example, full astrophysics coverage paired with computational and statistical methods includes:

```
astro-ph.CO
astro-ph.GA
astro-ph.SR
astro-ph.EP
astro-ph.HE
astro-ph.IM
physics.comp-ph
stat.AP
```

A profile that says what to leave out matters most for such a selection, because a run grades many papers outside your topics.

## Categories and profile work together

The categories decide what is graded, and your [profile](/using/writing-a-profile) decides which of these papers get a high grade:

- **Many categories and a narrow profile** find work from neighboring fields. A run grades more abstracts, and few of them reach the briefing.
- **Few categories and a broad profile** follow one community. A run grades fewer abstracts, and work that was filed elsewhere is missed.

## Common starting configurations

These combinations are starting points for four research areas. A briefing says how many papers were screened, so you can adjust them after a few runs.

### Machine learning researcher

```
Core: cs.LG, cs.AI, stat.ML
Optional: cs.CV, cs.CL
```

### Computational astrophysicist

```
Core: astro-ph.CO, astro-ph.GA, astro-ph.IM
Optional: physics.comp-ph, physics.data-an, stat.AP
```

### Applied statistician

```
Core: stat.ME, stat.AP, stat.ML
Optional: cs.LG, stat.CO
```

### Theoretical CS

```
Core: cs.CC, cs.DS, cs.LO
Optional: math.CO, cs.CR
```

## Requests to arXiv

Aparture asks for a whole archive in one request where it can, so more categories of the same archive add no requests. All physics archives, `astro-ph` included, count as one. [arXiv ingestion](/concepts/arxiv-ingestion) has the details.

## Taxonomy changes

arXiv occasionally expands or reorganizes its category taxonomy, including adding the `econ.*` archive in 2016, reorganizing several `cs.*` subcategories in 2017, and introducing the `eess.*` (Electrical Engineering and Systems Science) archive in 2020. You can add newly relevant subcategories in Settings at any time.

## Next

- [How a run works](/concepts/pipeline)
- [Writing a good profile](/using/writing-a-profile)
