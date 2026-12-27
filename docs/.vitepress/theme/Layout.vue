<script setup>
import DefaultTheme from 'vitepress/theme';
import icon from '../../public/icon.svg?raw';

const { Layout } = DefaultTheme;
// The shapes of the logo without their colors, which custom.css sets for each theme.
const mark = icon.replace(/<style>.*?<\/style>/s, '');
</script>

<template>
  <Layout>
    <template #nav-bar-title-before>
      <span class="ap-mark ap-logo" aria-hidden="true" v-html="mark" />
      <span class="ap-wordmark">Ap<span class="ap-ar">ar</span>ture</span>
    </template>
  </Layout>
</template>
