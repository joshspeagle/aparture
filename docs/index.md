---
layout: page
sidebar: false
aside: false
title: Aparture
titleTemplate: Bringing the arXiv into focus
---

<div class="ap-home vp-doc">

<HomeHero>

Aparture uses your memory of your own research and reading to find the day's most relevant arXiv papers and write a good briefing about them. This memory is a folder of plain files with your profile, the papers of past runs, and your reactions to them.

It runs as a skill inside an AI product that you already use, or as an app with a model provider or a local model that you choose.

<template #caption>

An example day with invented papers. Each bar stands for a new paper. The red ones were read in full.

</template>
</HomeHero>

<div class="ap-row">
<div>

## What you get

Each run ends in one page. The page opens with what is new and names one paper to read. Each paper that was read in full then has an entry on its problem, idea, result, and limit. A list at the end gives every screened paper and the reason for its grades.

</div>

<Shot name="briefing-top" href="/example-briefing.html" alt="The top of an example briefing. The headline says that dividing by the detection probability removes a 0.28 dex bias in galaxy masses. The first paragraph explains this result." :width="900" :height="520">

The top of an example briefing. Its 48 papers, their authors, and their numbers are invented. [Open the whole page](/aparture/example-briefing.html){target="_self"}.

</Shot>

</div>

<div class="ap-row">
<div>

## What it remembers

Aparture keeps one folder of plain files that you can open and edit. It holds your profile, your rules, the papers of every run with their grades, the notes on the papers read in full, and your reactions. Every run starts from this folder and adds to it.

</div>

<Fig name="loop" alt="Four boxes in a row. The memory folder leads to a run, the run to a briefing, and the briefing to you. An arrow leads from you back to the memory folder, because your reactions are saved and the next run starts from them.">

When you star or skip a paper, similar papers can get a higher or lower grade in later runs. Your profile and your rules change when you edit them or accept an edit that a briefing proposes.

</Fig>

</div>

## Two ways to run it

Both ways follow the same instructions, write the same kind of page, and can share one memory folder.

<div class="ap-two">
<div>

### The skill

The skill is a folder of instructions and scripts for AI products that read the open Agent Skills format, such as Claude Code, Codex, Cursor, and Gemini CLI. The product's model does the work under your plan there, so you need no API key. You ask for a briefing in the chat, and you can ask about earlier papers there.

[Start with the skill](/start/skill)

</div>
<div>

### The app

The app runs on your own computer and opens in your browser. You choose a model for each step, from Anthropic, Google, OpenAI, OpenRouter, xAI, or [your own model server](/start/own-server). With a provider, a run that reads 12 papers in full costs [about \$1.50 to \$5](/start/keys#cost). You can also start runs from the command line, for example on a schedule.

[Start with the app](/start/app)

</div>
</div>

</div>
