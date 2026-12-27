# Verify your setup

After you added a key to `.env.local`, check it for free, and then try a small run.

## Check the keys and models {#check}

1. Start the app with `npm run dev`, open `http://localhost:3000`, and log in with your `ACCESS_PASSWORD`.
2. Open <span class="ui-action">Settings</span>. Under **Models**, each step shows the model that it uses.
3. Click <span class="ui-action">Check the keys and models, free</span>.

The page then lists each model with ✓ or ✗ and a message. No provider bills this check.

| Provider        | What the check does                                                                                   |
| --------------- | ----------------------------------------------------------------------------------------------------- |
| Anthropic       | Sends a small request to `count_tokens`, which tests the key, the model ID, and the form of a request |
| Google          | Sends a small message to `countTokens`, which tests the key, the model ID, and the form of a message  |
| OpenAI and xAI  | Looks up the model with your key                                                                      |
| OpenRouter      | Looks up the key, and whether a host of the model can hold replies to a JSON schema                   |
| Your own server | Asks the server for its list of models, and looks for yours in it                                     |

The check does not show whether your account has credit. A key can pass it and still fail in a run, with `429 insufficient_quota` from OpenAI, `403` from xAI, or `402` from OpenRouter.

## Try a small run {#small-run}

A small run tests arXiv, the provider, and the checks of the briefing together:

1. In <span class="ui-action">Settings</span>, set **Papers to read in full, at most** to 2, and choose one or two arXiv categories.
2. On the <span class="ui-action">Daily briefing</span> page, set the spending limit to \$2 and click <span class="ui-action">Start a run</span>.
3. When the briefing is in the list, open it.
4. Set the number of papers back to 12, and add the rest of your categories.

This is a real run, and its papers count as screened. Later runs leave them out.

## If something fails

| Message                                                   | What to do                                                                                              |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `No provider has a key in .env.local`                     | Add a key and restart `npm run dev` ([API keys](/getting-started/api-keys))                             |
| `… needs GOOGLE_AI_API_KEY in .env.local`, or another key | Add this key, or choose a model of another provider in Settings                                         |
| `You exceeded your current quota`                         | Add credit or billing at the provider ([Exhausted quotas](/reference/troubleshooting#exhausted-quotas)) |
| Google refuses `gemini-4-neon` or `gemini-4-carbon`       | Turn on billing, or choose `gemini-helium`                                                              |
| `The next call could pass the limit`                      | Go on with the run with a higher spending limit                                                         |

[Troubleshooting](/reference/troubleshooting) has more messages.

## Next

Continue to [Your first briefing](/using/first-briefing).
