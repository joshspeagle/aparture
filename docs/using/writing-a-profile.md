# Writing a good profile

Your research profile is the text that every paper is graded against. It is `profile.md` in your [memory folder](/add-ons/agent-skill#the-memory-folder), and you edit it on the <span class="ui-action">Profile</span> page. The agent skill uses the same file.

Write one to four paragraphs, the way you would explain your work to a new collaborator. About 150 to 300 words are enough. Clear sentences about your research problems work better than lists of keywords.

## Starter templates

While your profile is empty, the page offers four examples. <span class="ui-action">Use this one</span> puts an example into the editor. Nothing is saved until you click <span class="ui-action">Save</span>. If you have not chosen any arXiv categories, saving also sets those of the example.

| Template                                    | What it shows                                                       | Categories                                    |
| ------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------- |
| **Focused: Bayesian cosmology**             | One subfield, as in the first worked example below                  | `astro-ph.CO` + `astro-ph.IM`                 |
| **Breadth: ML + statistics + astrophysics** | Three disciplines, with the most papers for each run                | 19 categories of `cs`, `stat`, and `astro-ph` |
| **Applied machine learning**                | Usable methods with careful evaluation                              | `cs.LG` + `stat.ML` + `cs.CL`                 |
| **Fill-in template**                        | Sentences with placeholders for your field, methods, and exclusions | `cs.LG` + `stat.ML`                           |

## What reads your profile

| Step                        | How it uses the profile                                                         |
| --------------------------- | ------------------------------------------------------------------------------- |
| Grading                     | Decides the Fit of each paper and names the part of the profile that it matches |
| Ranking                     | Orders the best papers and chooses the ones to read in full                     |
| Reading                     | Decides what the notes on a paper pay attention to                              |
| Writing, and the fact check | Connects a paper to your work in "For your work"                                |
| Proposing a change          | Is the text that a proposed edit would change                                   |
| Podcast                     | Tells the hosts who listens                                                     |

Many profiles do not say which topics are core. The grading model then takes the topics with the most detail as core. Say it yourself to be sure.

## What to include

An effective profile specifies the methods you use, your application domains, your preferences for methodological versus applied breadth, and explicit anti-interests.

### Methods you care about

Name the specific methodological families central to your research, such as _"hierarchical Bayesian models"_, _"transformer architectures"_, _"stochastic differential equations"_, or _"variational autoencoders"_. Naming concrete methods lets the models distinguish tools you actively develop or apply from unrelated techniques in the same broad discipline. For example, specifying _"Bayesian inference and simulation-based inference for cosmology"_ gives the grading model more to work with than writing _"statistics"_ or _"astronomy"_.

### Applications and domains

Specify the physical, biological, or empirical systems where you apply those methods, such as _"galaxy population inference"_, _"natural language processing for clinical notes"_, _"protein structure prediction"_, or _"high-frequency market microstructure"_. Pairing methods with domains defines the exact intersection you care about, allowing the grading model to distinguish a paper on transformers for genomics from a paper on transformer optimization theory.

### Breadth and depth preferences

State explicitly whether you prioritize new methodological contributions, theoretical guarantees, empirical benchmarks, or review articles. Including a direct preference statement such as _"I prefer methodological contributions over pure benchmarking"_, _"I want a mix of applied and theoretical work"_, or _"I do not read survey or review papers"_ helps the grading model with papers on the edge of your interests.

### Anti-interests

A profile that lists only positive topics often admits large volumes of adjacent papers from neighboring high-volume categories. State what you want to leave out:

- _"Not interested in computer-vision papers without a general methodological contribution."_
- _"Not interested in purely empirical leaderboard papers."_
- _"Skip reinforcement learning papers unless they establish a new theoretical convergence result."_

Explicit anti-interests are particularly effective when your field shares arXiv categories with a higher-volume discipline (such as statistical methodology overlapping with deep learning in `stat.ML` and `cs.LG`).

## What to leave out

Avoid these patterns:

- **Rigid author or metadata rules**: Statements such as _"Always include papers from authors X, Y, Z"_ or _"Never include papers with more than 10 authors"_ are brittle and distract from topical evaluation.
- **Unstructured keyword lists**: Lists such as _"Keywords: neural networks, deep learning, transformers, attention, optimization"_ encourage surface token matching rather than argument-level comprehension, admitting papers that mention a term in passing while missing papers that address the same problem under different terminology.
- **Meta-instructions to the language model**: Directives such as _"Be strict about relevance"_ or _"Prefer papers with code"_ belong in your [rules](#rules).
- **Unanchored personal references**: Phrases such as _"Similar to Alice's research group"_ provide no context to the model unless the underlying topics are stated explicitly.
- **Hedging language**: Replace tentative phrasing (_"I guess I might be interested in…"_) with direct declarative statements of scope.

## Worked examples: narrow and broad profiles {#two-worked-examples}

### Narrow profile (single subfield, ~150 words)

> I work on hierarchical Bayesian models for galaxy population inference in
> observational cosmology. Specifically, I care about methods that let us
> combine noisy per-object measurements (redshifts, luminosities, shapes)
> into population-level statements about galaxy evolution, large-scale
> structure, or cosmological parameters.
>
> Methodological topics I actively follow:
>
> - Hierarchical Bayes and selection-effect modelling
> - Simulation-based inference (ABC, neural density estimation,
>   normalizing flows)
> - Gaussian processes and their kernels for astronomical time series
> - Model comparison via marginal likelihoods
>
> I also follow adjacent work in statistics and machine learning when it
> introduces tools that transfer to my setting (e.g. a new SBI method
> benchmarked on a toy problem is relevant; a new image-classification
> benchmark is not).
>
> Not interested in:
>
> - Pure N-body simulations or purely theoretical cosmology without an
>   inferential contribution
> - Vision-only deep-learning papers
> - Reinforcement learning

This profile succeeds because it defines the core intersection (Bayesian inference, galaxy populations, and observational cosmology), enumerates specific methodological families, states an explicit rule for when adjacent statistics or ML papers transfer, and carves out high-volume neighboring topics (pure theory, computer vision, and reinforcement learning).

### Broad profile (interdisciplinary, ~200 words)

> I'm an interdisciplinary researcher working at the intersection of
> machine learning theory, computational physics, and statistical
> methodology. My work doesn't fit cleanly in one arXiv category, so I
> follow several fields.
>
> Machine learning side: I care about theoretical work on optimization,
> generalization, and the geometry of neural networks. I follow empirical
> work on transformers and diffusion models only when it introduces a new
> mechanism or a surprising result, rather than routine benchmark papers. I'm
> skeptical of benchmark-only contributions and of work claiming
> generality from narrow empirical studies.
>
> Physics side: I'm interested in ML-assisted simulation (neural
> surrogates, operator learning) and in physics-informed learning
> methods. Both lattice-physics and molecular-dynamics applications are
> in scope. I'm less interested in pure applied condensed-matter papers
> unless the ML contribution is substantial.
>
> Statistics side: I care about new inference methods for high-dimensional
> problems, especially variational and MCMC methods, and work at the
> boundary of probability theory and ML generalization.
>
> I don't want to see:
>
> - Computer vision papers unless they introduce a method with broader
>   applicability
> - Pure NLP / language-model capability papers
> - Quantum-computing ML papers unless they show real empirical gains
> - Reviews and position papers

This interdisciplinary profile succeeds because it separates the three constituent fields clearly, specifies the exact condition under which empirical or applied papers qualify inside each domain, and excludes the three largest neighboring literature streams (computer vision, capability-focused NLP, and quantum ML) that would otherwise dominate the daily fetch.

## Anti-patterns

### Keyword soup

> Deep learning, transformers, attention mechanisms, BERT, GPT, language
> models, NLP, machine translation, summarization, question answering,
> sentiment analysis, fine-tuning, pretraining, in-context learning,
> instruction tuning, RLHF, DPO, LoRA, PEFT.

Because a comma-separated term list provides no hierarchy or research question, a model can match single words and miss papers that study the same mechanism under more specific terminology (such as _"mixture-of-experts routing"_).

**Improved formulation**: Write complete sentences that state the problem and method family: _"I work on parameter-efficient fine-tuning methods for large language models, particularly low-rank adaptation approaches such as LoRA and QLoRA, alongside instruction-tuning and preference-optimization methods (RLHF and DPO)."_

### Contradictory signals

> I'm interested in deep learning papers, especially new architectures.
> However, I'm also interested in statistics papers that don't use deep
> learning. I'm interested in applications in biology, but I don't really
> care about pure biology papers.

When adjacent sentences pull in opposite directions without stating how they relate, the grading model has to guess which one you mean. State the unifying criterion directly: _"I work at the intersection of deep learning and classical statistical methodology, with applications to quantitative biology; pure statistics or pure ML papers are relevant only when their methods transfer to biological data."_

### Over-specification

> I am interested in papers that score at least 8.5 on the relevance
> scale. The filter should flag any paper with more than 12 authors.
> Always include papers from arXiv categories cs.LG and stat.ML on
> Mondays and Thursdays.

A profile cannot change the categories, the limits, or the days of a run. Set the categories in **Settings**, and see [Changing the settings](/using/tuning-the-pipeline) for the rest.

## Earlier profiles {#earlier-profiles}

Aparture keeps the old profile in `profile-history/` whenever the text changes, by your hand or by a proposed edit that you accepted. To go back to one:

1. Open <span class="ui-action">Profile</span> and choose a date under **Earlier profiles**. The date is the day on which that text was replaced.
2. Click <span class="ui-action">Put it into the editor</span>.
3. Click <span class="ui-action">Save</span>. The present text then becomes an earlier profile too.

The list also shows named profiles that an older version of Aparture kept in this browser. The memory folder holds one profile at a time.

If another program changed the file while you were typing, saving fails with a message, and your text stays in the editor.

## Rules {#rules}

The profile says what you work on. Your rules say how papers are chosen and how the briefing is written. They are in `learned.md`, and you edit them below the profile. Write one rule on each line that starts with a hyphen, under one of three headings:

| Heading       | Which steps read it                       | Example                                        |
| ------------- | ----------------------------------------- | ---------------------------------------------- |
| **Selection** | Grading, ranking, and the notes on papers | "Benchmark-only papers count as adjacent work" |
| **Writing**   | Writing, correcting, and the fact check   | "Open each theme with its main number"         |
| **Podcast**   | The plan and the script of a podcast      | "Keep the episode brisk"                       |

Use at most 12 rules under a heading. When a rule conflicts with the profile, the profile wins. A briefing can propose a new rule, and you accept or decline it on the page ([Giving feedback](/using/giving-feedback#proposed-changes)).

## Next

- [Giving feedback](/using/giving-feedback): How reactions lead to a proposed change.
- [How a run works](/concepts/pipeline): What each step does.
