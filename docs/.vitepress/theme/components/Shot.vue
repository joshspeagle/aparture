<script setup>
import { withBase } from 'vitepress';

defineProps({
  // The picture's name in public/shots/, without "-light.png" or "-dark.png".
  name: { type: String, required: true },
  alt: { type: String, required: true },
  width: { type: Number, required: true },
  height: { type: Number, required: true },
  // Numbered marks, each [left, top] in percent of the picture.
  pins: { type: Array, default: () => [] },
  href: { type: String, default: '' },
});
</script>

<!-- A picture of the app or of a briefing, taken once in each theme. -->
<template>
  <figure class="ap-figure ap-shot">
    <component
      :is="href ? 'a' : 'div'"
      class="ap-shot-frame"
      :href="href ? withBase(href) : undefined"
      :target="href ? '_self' : undefined"
    >
      <template v-for="theme in ['light', 'dark']" :key="theme">
        <img
          :class="`ap-shot-${theme}`"
          :src="withBase(`/shots/${name}-${theme}.png`)"
          :alt="alt"
          :width="width"
          :height="height"
          loading="lazy"
        />
      </template>
      <span
        v-for="([left, top], i) in pins"
        :key="i"
        class="ap-pin"
        :style="{ left: `${left}%`, top: `${top}%` }"
        aria-hidden="true"
        >{{ i + 1 }}</span
      >
    </component>
    <figcaption v-if="$slots.default"><slot /></figcaption>
  </figure>
</template>
