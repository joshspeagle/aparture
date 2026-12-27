// Typed error for provider content refusals (HTTP 422 + `code: 'CONTENT_REFUSAL'`
// from any model route). The routes make it from RefusalError in
// lib/llm/RefusalError.js.
//
// A refusal is **deterministic**: sending the identical prompt to the identical
// classifier again returns the identical refusal, so callWithRetries gives up on
// this error at once.

export class ContentRefusalError extends Error {
  constructor({ provider, message }) {
    super(message);
    this.name = 'ContentRefusalError';
    this.code = 'CONTENT_REFUSAL';
    this.retryable = false;
    this.provider = provider;
  }
}

export const isContentRefusal = (error) => error?.code === 'CONTENT_REFUSAL';
