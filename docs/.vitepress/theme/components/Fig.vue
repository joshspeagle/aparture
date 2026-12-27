<script setup>
import { computed } from 'vue';
import { data } from '../figures.data.js';

const props = defineProps({
  name: { type: String, required: true },
  alt: { type: String, required: true },
});
const drawing = computed(() => data[props.name]);
</script>

<!-- One drawing of figures/, with the caption that the page gives as its content. -->
<template>
  <figure class="ap-figure">
    <div
      class="ap-figure-frame"
      :class="{ 'ap-scrolls': drawing.scrolls }"
      :tabindex="drawing.scrolls ? 0 : undefined"
      role="img"
      :aria-label="alt"
    >
      <div :class="{ 'ap-wide': drawing.narrow }" v-html="drawing.wide" />
      <div v-if="drawing.narrow" class="ap-narrow" v-html="drawing.narrow" />
    </div>
    <figcaption v-if="$slots.default"><slot /></figcaption>
  </figure>
</template>
