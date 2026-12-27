import '@testing-library/jest-dom/vitest';
import { mkdtempSync } from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';

// Keep the suite hermetic. A developer's shell (or a sourced .env.local) can
// export real provider keys, a contact email, a reports or memory directory, a
// model or speech service, or a Google sign-in; left in place, the keys flow
// through route auth into callModel's input and change fixture hashes, and the
// others change request headers, write paths, and whose account a request acts
// for. Tests that need any of these set them explicitly.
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
  'APARTURE_OPENROUTER_MODELS',
  'ELEVENLABS_API_KEY',
  'ARXIV_CONTACT_EMAIL',
  'APARTURE_REPORTS_DIR',
  'APARTURE_MEMORY_DIR',
  'APARTURE_SPEECH_URL',
  'APARTURE_SPEECH_KEY',
  'APARTURE_SPEECH_MODEL',
  'APARTURE_SPEECH_VOICES',
  'APARTURE_ELEVENLABS_VOICES',
  'GOOGLE_APPLICATION_CREDENTIALS',
  'GOOGLE_CLOUD_PROJECT',
  'CLOUDSDK_CONFIG',
  'ACCESS_PASSWORD',
  'APARTURE_TEST_PROMPT_OVERRIDE',
  'APARTURE_TEST_CHECK_PROMPT_OVERRIDE',
]) {
  delete process.env[name];
}

// The home folder can name the developer's own memory folder (lib/memory/folder.js).
process.env.HOME = process.env.USERPROFILE = mkdtempSync(path.join(os.tmpdir(), 'aparture-home-'));

// Model calls go through node:https (lib/llm/providerPost.js), where stubbing
// fetch does not reach them. Refuse them here, so that a test which forgets to
// point PROVIDERS at a local server fails instead of calling a real provider.
https.request = (url) => {
  throw new Error(`blocked a live request in a test: ${new URL(url).host}`);
};
