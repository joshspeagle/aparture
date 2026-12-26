// Model calls of the daily run. It has no browser tab and no server, so the
// calls go straight to the provider, under the retry policy of the app's stages.

import { callCost } from '../analyzer/costEstimate.js';
import { isContentRefusal } from '../analyzer/ContentRefusalError.js';
import { parseRouteError } from '../analyzer/RateLimitError.js';
import { callWithRetries } from '../analyzer/rateLimit.js';
import { invokeRoute } from '../headless/inProcessRoute.js';
import { openModelRequest } from '../llm/modelRequest.js';
import { readOwnServer } from '../llm/ownServer.js';
import { PROVIDERS } from '../llm/providers.js';
import { extractParsed } from '../llm/structured/extractParsed.js';
import { estimateTokens } from '../llm/tokenBudget.js';
import { getModel, providerKeyForModel, STAGE_MODELS } from '../../utils/models.js';
import { readJson, writeJson } from './files.js';

// Held back for the reply of an open call, reasoning included. A longer reply
// can take the run past its limit by the difference.
const REPLY_TOKENS = 10_000;

function overLimit(spent, limit) {
  const error = new Error(
    `The next call could pass the limit of $${limit.toFixed(2)} for this run ` +
      `($${spent.toFixed(2)} spent). To go on from here, run it again with a higher --limit.`
  );
  return Object.assign(error, { retryable: false });
}

/**
 * Whether a failure comes from this one request, so that a different one can
 * succeed: the model declined it, it or its reply was too long, the reply took
 * too long, or it was not JSON.
 */
export const isAboutRequest = (error) =>
  isContentRefusal(error) ||
  error.status === 413 ||
  ['OUTPUT_TRUNCATED', 'UNUSABLE_REPLY', 'MODEL_TIMEOUT'].includes(error.code);

function apiKeyFor(modelId) {
  const provider = providerKeyForModel(modelId);
  if (provider === 'own-server') {
    const { error, apiKey } = readOwnServer();
    if (error) throw new Error(error);
    return apiKey;
  }
  const setting = PROVIDERS[provider].apiKeyEnv;
  if (!process.env[setting]) throw new Error(`${modelId} needs ${setting} in .env.local.`);
  return process.env[setting];
}

/**
 * The model for each step: the one that config.json names under `models`, or
 * the app's default for the first provider with a key.
 *
 * @param {{grading?: string, ranking?: string}} [named]
 */
export function chooseModels(named) {
  const provider = Object.keys(STAGE_MODELS).find(
    (name) => process.env[PROVIDERS[name.toLowerCase()].apiKeyEnv]
  );
  const defaults = STAGE_MODELS[provider];
  const models = {
    grading: named?.grading ?? defaults?.scoringModel,
    ranking: named?.ranking ?? defaults?.briefingModel,
  };
  for (const [step, model] of Object.entries(models)) {
    if (!model) throw new Error('No API key is set in .env.local, so no model can be called.');
    if (!getModel(model)) throw new Error(`config.json names an unknown ${step} model, ${model}.`);
    apiKeyFor(model);
  }
  return models;
}

// A route, because the shared retry policy reads the errors that routes send.
async function modelRoute(req, res) {
  const { callModel, send, fail } = openModelRequest(res);
  try {
    send(200, { reply: extractParsed(await callModel(req.body)) });
  } catch (error) {
    fail(error, 'The model call failed');
  }
}

/**
 * @param {Object} options
 * @param {string} options.usageFile  keeps every billed call, so that a run that
 *   goes on after a stop counts what it spent before
 * @param {number} options.limit  US dollars
 * @param {(line: string) => void} [options.log]
 * @returns {Promise<{ask: Function, spent: () => number, isPriced: () => boolean}>}
 *   `ask({ model, prompt, name, schema })` returns the parsed reply. `isPriced`
 *   is false when a call has no known price, and `spent` leaves it out.
 */
export async function openModels({ usageFile, limit, log = () => {} }) {
  const calls = (await readJson(usageFile)) ?? [];
  let reserved = 0;
  let writing = Promise.resolve();

  const costs = () => calls.map((call) => callCost(call.model, call));
  const spent = () => costs().reduce((sum, cost) => sum + (cost ?? 0), 0);

  const record = async (model, usage) => {
    calls.push(...usage.map((call) => ({ model, ...call })));
    // One write at a time, because calls end while others are being saved.
    const saved = writing.then(() => writeJson(usageFile, calls));
    writing = saved.catch(() => {});
    try {
      await saved;
    } catch (error) {
      // Sending the call again would pay for it again.
      throw Object.assign(error, { retryable: false });
    }
  };

  async function send({ model, prompt, name, schema }) {
    const tokensIn = estimateTokens({ text: prompt });
    const highest = callCost(model, { tokensIn, tokensOut: REPLY_TOKENS }) ?? 0;
    if (spent() + reserved + highest > limit) throw overLimit(spent(), limit);
    reserved += highest;
    const provider = providerKeyForModel(model);
    try {
      const { status, body } = await invokeRoute(modelRoute, {
        body: {
          provider,
          model: getModel(model).apiId,
          prompt,
          apiKey: apiKeyFor(model),
          structuredOutput: { name, description: name, schema },
        },
      });
      // A call that got no reply in time has usually been billed.
      const unreported = body.code === 'MODEL_TIMEOUT' && body.usage.length === 0;
      await record(model, unreported ? [{ tokensIn, tokensOut: REPLY_TOKENS }] : body.usage);
      if (status !== 200) await parseRouteError({ status, json: async () => body }, provider);
      return body.reply;
    } finally {
      reserved -= highest;
    }
  }

  return {
    ask: (request) =>
      callWithRetries(() => send(request), {
        provider: () => providerKeyForModel(request.model),
        onRetry: (error, retry) => log(`${error.message}. Trying again (${retry}).`),
      }),
    spent,
    isPriced: () => !costs().includes(null),
  };
}
