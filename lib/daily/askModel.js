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

// Held back for the reply of an open call, reasoning included, unless the caller
// names another number. A longer reply can take the run past its limit by the
// difference.
const REPLY_TOKENS = 10_000;

/** The most that a request should cost. One that is only planned has `tokensIn` for its prompt. */
const highestCost = ({ model, prompt, tokensIn, replyTokens = REPLY_TOKENS }) =>
  callCost(model, {
    tokensIn: tokensIn ?? estimateTokens({ text: prompt }),
    tokensOut: replyTokens,
  }) ?? 0;

function overLimit(spent, limit) {
  const error = new Error(
    `The next call could pass the limit of $${limit.toFixed(2)} for this run ` +
      `($${spent.toFixed(2)} spent). To go on from here, run it again with a higher limit (--limit).`
  );
  return Object.assign(error, { retryable: false, code: 'OVER_LIMIT' });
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

/** Whether a step that the run can do without may fail in this way. */
export const isOptional = (error) => isAboutRequest(error) || error.code === 'OVER_LIMIT';

/** The failure of one request whose reply lacks what was asked for. */
export const unusableReply = (message) =>
  Object.assign(new Error(message), { retryable: false, code: 'UNUSABLE_REPLY' });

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

// The setting of the app whose default each step takes.
const DEFAULT_MODELS = {
  grading: 'scoringModel',
  ranking: 'briefingModel',
  reading: 'pdfModel',
  writing: 'briefingModel',
  checking: 'scoringModel', // Another model than the writer's, where the provider has one.
};

/**
 * The model for each of the steps: the one that config.json names under `models`, or
 * the app's default for the first provider with a key.
 *
 * @param {{grading?: string, ranking?: string, reading?: string, writing?: string,
 *   checking?: string}} [named]
 * @param {string[]} [steps]  the steps that the command needs, all by default
 */
export function chooseModels(named, steps = Object.keys(DEFAULT_MODELS)) {
  const provider = Object.keys(STAGE_MODELS).find(
    (name) => process.env[PROVIDERS[name.toLowerCase()].apiKeyEnv]
  );
  const defaults = STAGE_MODELS[provider];
  const models = Object.fromEntries(
    steps.map((step) => [step, named?.[step] ?? defaults?.[DEFAULT_MODELS[step]]])
  );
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
    const result = await callModel(req.body);
    send(200, { reply: req.body.structuredOutput ? extractParsed(result) : result.text });
  } catch (error) {
    fail(error, 'The model call failed');
  }
}

/**
 * @param {Object} options
 * @param {string} options.usageFile  keeps every billed call, so that a run that
 *   goes on after a stop counts what it spent before
 * @param {number} options.limit  US dollars
 * @param {AbortSignal} [options.signal]  ends the run before the next call
 * @param {(line: string) => void} [options.log]
 * @returns {Promise<{ask: Function, spent: () => number, callsLeft: Function}>}
 *   `ask({ model, prompt, name, schema, replyTokens })` returns the parsed reply,
 *   or its text when there is no schema. `spent` leaves out a call without a
 *   known price. `callsLeft(requests, held)` is how many
 *   of the requests, from the first, fit into the limit beside the ones in `held`.
 */
export async function openModels({ usageFile, limit, signal, log = () => {} }) {
  const calls = (await readJson(usageFile)) ?? [];
  let reserved = 0;
  let writing = Promise.resolve();
  let isPriced = true;

  const costs = () => calls.map((call) => callCost(call.model, call));
  const spent = () => costs().reduce((sum, cost) => sum + (cost ?? 0), 0);

  const record = async (model, usage) => {
    calls.push(...usage.map((call) => ({ model, ...call })));
    if (isPriced && costs().includes(null)) {
      isPriced = false;
      log('A model has no known price, so its calls are not in the cost.');
    }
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

  async function send({ model, prompt, name, schema, replyTokens = REPLY_TOKENS }) {
    const highest = highestCost({ model, prompt, replyTokens });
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
          ...(schema && { structuredOutput: { name, description: name, schema } }),
        },
      });
      // A call that got no reply in time has usually been billed.
      const unreported = body.code === 'MODEL_TIMEOUT' && body.usage.length === 0;
      const timedOut = [{ tokensIn: estimateTokens({ text: prompt }), tokensOut: replyTokens }];
      await record(model, unreported ? timedOut : body.usage);
      if (status !== 200) await parseRouteError({ status, json: async () => body }, provider);
      return body.reply;
    } finally {
      reserved -= highest;
    }
  }

  return {
    async ask(request) {
      let done;
      const call = async () => (done = { reply: await send(request) }).reply;
      try {
        return await callWithRetries(call, {
          provider: () => providerKeyForModel(request.model),
          signal,
          onRetry: (error, retry) => log(`${error.message}. Trying again (${retry}).`),
        });
      } catch (error) {
        if (done) return done.reply; // Paid for, though the run stops now.
        throw error;
      }
    },
    spent,
    callsLeft(requests, held = []) {
      const kept = held.reduce((sum, request) => sum + highestCost(request), 0);
      let left = limit - spent() - reserved - kept;
      const tooMany = requests.findIndex((request) => (left -= highestCost(request)) < 0);
      return tooMany === -1 ? requests.length : tooMany;
    },
  };
}
