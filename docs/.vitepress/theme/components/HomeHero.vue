<script setup>
import { withBase } from 'vitepress';
import { data } from '../figures.data.js';
</script>

<template>
  <section class="ap-hero">
    <div class="ap-hero-words">
      <h1>Ap<span class="ap-ar">ar</span>ture</h1>
      <p class="ap-hero-line">Bringing the <span class="ap-ar">ar</span>Xiv into focus</p>
      <slot />
      <p class="ap-hero-actions">
        <a class="ap-button ap-button-main" :href="withBase('/start/skill.html')"
          >Start with the skill</a
        >
        <a class="ap-button" :href="withBase('/start/app.html')">Start with the app</a>
      </p>
    </div>
    <figure class="ap-hero-figure">
      <div
        role="img"
        aria-label="Forty-eight bars stand for the new papers of an example day. Five of them are red, and lines lead from these through the Aparture logo to a page that lists the five papers. The first of the five is marked as the one to open."
      >
        <div class="ap-wide" v-html="data.day.wide" />
        <div class="ap-narrow" v-html="data.day.narrow" />
      </div>
      <figcaption><slot name="caption" /></figcaption>
    </figure>
  </section>
</template>
