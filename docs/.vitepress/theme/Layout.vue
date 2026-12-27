<script setup>
import { useData } from 'vitepress';
import DefaultTheme from 'vitepress/theme';
import icon from '../../public/icon.svg?raw';

const { Layout } = DefaultTheme;
const { theme } = useData();
// The shapes of the logo without their colors, which custom.css sets for each theme.
const mark = icon.replace(/<style>.*?<\/style>/s, '');
</script>

<template>
  <Layout>
    <template #nav-bar-title-before>
      <span class="ap-mark ap-logo" aria-hidden="true" v-html="mark" />
      <span class="ap-wordmark">Ap<span class="ap-ar">ar</span>ture</span>
    </template>
    <!-- VitePress shows its own footer only on pages without a sidebar. -->
    <template #doc-after>
      <footer class="ap-footer">
        <p>{{ theme.footer.message }}</p>
        <p>{{ theme.footer.copyright }}</p>
      </footer>
    </template>
  </Layout>
</template>
