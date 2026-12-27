---
layout: home

hero:
  name: <span class="hero-name">Ap<span class="ar-highlight">ar</span>ture</span>
  text: <span class="tagline-text">Bringing the <span class="arxiv-highlight"><span class="arxiv-ar-highlight">ar</span>Xiv</span> into focus</span>
  tagline: One daily briefing of the new arXiv papers in your field, checked against its sources.
  actions:
    - theme: brand
      text: Get Started
      link: /getting-started/install
    - theme: alt
      text: View on GitHub
      link: https://github.com/joshspeagle/aparture
---

<script setup>
import { withBase } from 'vitepress';
</script>

Aparture reads the daily arXiv listings, so that you can stop skimming them. You describe your research in plain English and choose the arXiv categories you follow. Each run grades every new abstract in those categories for its fit to your work and for its strength. It reads the best papers in full, up to 12, and writes one briefing. The briefing is checked against the papers' notes and abstracts before you see it, and a problem that could not be corrected is named on the page.

Aparture runs as a web application on your own computer, with your own API keys, or as an agent skill inside a product such as Claude Code, with your existing subscription. You star, skip, or comment on papers on the briefing's page. When your reactions give a reason for it, a later briefing proposes one edit to your profile or asks you one question. Nothing changes until you accept.

arXiv has not reviewed or approved Aparture.

<div class="landing-cards">

<div class="landing-card">
<div class="landing-icon">📝</div>

### A profile in plain prose

You describe your research the way you would explain it to a colleague. The models that grade, choose, read, and write all get that description.

</div>

<div class="landing-card">
<div class="landing-icon">📰</div>

### One briefing per run

Each run writes one page. It says what is new, which papers to read first, and what each paper found, with its limits.

</div>

<div class="landing-card">
<div class="landing-icon">🔁</div>

### Feedback becomes profile edits

Star, skip, or comment on papers as you read. A later briefing can propose one edit to your profile and name the papers behind it. You accept it, change it, or say no.

</div>

<div class="landing-card">
<div class="landing-icon">🧩</div>

### Web app or agent skill

Run the web app in your browser, with models of Anthropic, OpenAI, Google, xAI, or OpenRouter, or on your own server. Or run the agent skill inside a product such as Claude Code, without API keys. Both can use the same folder for your profile and past runs.

</div>

</div>

## Get started

<div class="step-cards step-cards-3">

<a class="step-card" :href="withBase('/getting-started/install.html')">
  <span class="step-number">STEP 01</span>
  <h4>Install</h4>
  <p>Install Node.js, clone the repository, and set a password.</p>
</a>

<a class="step-card" :href="withBase('/getting-started/api-keys.html')">
  <span class="step-number">STEP 02</span>
  <h4>API keys (web app)</h4>
  <p>Add a provider key to <code>.env.local</code>. The agent skill needs none.</p>
</a>

<a class="step-card" :href="withBase('/getting-started/verify-setup.html')">
  <span class="step-number">STEP 03</span>
  <h4>Verify setup</h4>
  <p>Check your keys and models for free, then do a small run.</p>
</a>

</div>

<div class="step-cards step-cards-cta">

<a class="step-card step-card-cta" :href="withBase('/using/first-briefing.html')">
  <span class="step-number">WEB APPLICATION</span>
  <h4>Start in the browser →</h4>
  <p>Write a profile, choose categories, and start your first run.</p>
</a>

<a class="step-card step-card-cta" :href="withBase('/add-ons/agent-skill.html')">
  <span class="step-number">AGENT SKILL</span>
  <h4>Run in Claude Code →</h4>
  <p>Install the skill, describe your research, and get each briefing as one page. It needs Python and no API key.</p>
</a>

</div>

The [Guide](/using/first-briefing) covers daily use, from the first run to reactions and your profile. [Running as an agent skill](/add-ons/agent-skill) covers the skill and the memory folder. [Under the Hood](/concepts/pipeline) explains how a run works, and [Reference](/reference/environment) lists environment variables, prompt files, and solutions to common problems.

<div class="landing-footer">

MIT License · Built in collaboration with Claude · [Report an issue](https://github.com/joshspeagle/aparture/issues)

_Originally built to help the author ([Josh Speagle](https://joshspeagle.com/)) manage daily paper monitoring across cs, stat, and astro-ph._

</div>
