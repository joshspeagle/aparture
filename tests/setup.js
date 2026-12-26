import '@testing-library/jest-dom/vitest';
import https from 'node:https';

// Keep the suite hermetic. A developer's shell (or a sourced .env.local) can
// export real provider keys, a contact email, or a reports directory; left in
// place, the keys flow through route auth into callModel's input and change
// fixture hashes, and the others change request headers and write paths.
// Tests that need any of these set them explicitly.
for (const name of [
  'CLAUDE_API_KEY',
  'GOOGLE_AI_API_KEY',
  'OPENAI_API_KEY',
  'XAI_API_KEY',
  'OPENROUTER_API_KEY',
  'APARTURE_LLM_URL',
  'APARTURE_LLM_KEY',
  'APARTURE_LLM_MODELS',
  'APARTURE_LLM_CONTEXT',
  'APARTURE_LLM_IMAGES',
  'APARTURE_OPENROUTER_MODELS',
  'ARXIV_CONTACT_EMAIL',
  'APARTURE_REPORTS_DIR',
]) {
  delete process.env[name];
}

// Model calls go through node:https (lib/llm/providerPost.js), where stubbing
// fetch does not reach them. Refuse them here, so that a test which forgets to
// point PROVIDERS at a local server fails instead of calling a real provider.
https.request = (url) => {
  throw new Error(`blocked a live request in a test: ${new URL(url).host}`);
};
