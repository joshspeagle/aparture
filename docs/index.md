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

<template #caption>

An example day with invented papers. Each bar stands for a new paper, and its length follows the length of the title. The red ones were read in full.

</template>
</HomeHero>

<div class="ap-row">
<div>

## What you get

Each run ends in one page. It opens with what is new and names one paper to read. The papers that were read in full have entries that explain the problem, the idea, the result, and the limit. The page ends with a list of all screened papers and the reason for each grade.

</div>

<Shot name="briefing" href="/example-briefing.html" alt="The top of an example briefing. The headline says that dividing by the detection probability removes a 0.28 dex bias in galaxy masses. Three paragraphs follow, and the last one names the paper to read." :width="900" :height="785">

The top of an example briefing. Its 48 papers, their authors, and their numbers are invented. [Open the whole page](/aparture/example-briefing.html){target="_self"}.

</Shot>

</div>

<div class="ap-row">
<div>

## What it remembers

Aparture keeps a folder of plain files on your computer. In a chat that keeps no files, the skill gives you the folder as a ZIP file, and you attach it to your next chat. The folder holds your profile, your rules, the papers of every run with their grades, the notes on the papers read in full, and your reactions. Every run starts from this folder and adds to it.

</div>

<Fig name="loop" alt="Four boxes in a row. The memory folder leads to a run, the run to a briefing, and the briefing to you. An arrow leads from you back to the memory folder, because your reactions are saved and the next run starts from them.">

A star or a skip can change the grades of similar papers in later runs. Your profile and your rules change when you edit them or accept an edit that a briefing proposes.

</Fig>

</div>

## Two ways to run it

Both ways follow the same instructions, write the same kind of page, and can share one memory folder.

<div class="ap-two">
<div>

### The skill

An agent skill (a folder of instructions and scripts for a model) runs inside a product such as Claude Code. The product's own model does the work under your subscription, so you need no API key. You ask for a briefing in the chat, and you can ask about earlier papers there.

[Start with the skill](/start/skill)

</div>
<div>

### The app

The app runs in your browser, on your own computer. You choose the models, from Anthropic, Google, OpenAI, xAI, OpenRouter, or your own server, and pay the provider for each run. The [planned price](/start/keys#cost) of a run with 12 full reads is \$1.50 to \$5. A command line does the same runs on a schedule.

[Start with the app](/start/app)

</div>
</div>

## What has been tried

The skill has run from start to finish on two real arXiv days, with Claude in a cloud session. The app's new version, from December 2026, passes its automated tests. It has not yet run with a real model.

The code is [on GitHub](https://github.com/joshspeagle/aparture) under the MIT license. Thank you to arXiv for use of its open access interoperability. This product was not reviewed or approved by, nor does it necessarily express or reflect the policies or opinions of, arXiv.

</div>
