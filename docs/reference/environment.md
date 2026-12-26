# Environment variables

Aparture reads its authentication secrets and runtime configuration flags from `.env.local` in the repository root. This file is gitignored; if you have not created it yet, follow the steps in [Install](/getting-started/install).

You need `ACCESS_PASSWORD` for the web app, and one provider key or [your own model server](#your-own-model-server). Everything else is optional. The app and the [command line](/add-ons/headless-runner) read the same file. Settings such as your categories and models are in `config.json` in the [memory folder](/add-ons/agent-skill#the-memory-folder).

```bash
# .env.local (gitignored, repository root)
ACCESS_PASSWORD=change-me
CLAUDE_API_KEY=
OPENAI_API_KEY=
GOOGLE_AI_API_KEY=
XAI_API_KEY=
OPENROUTER_API_KEY=

# Optional
# ARXIV_CONTACT_EMAIL=you@example.edu
# APARTURE_LLM_URL=http://localhost:11434/v1
# APARTURE_LLM_MODELS=qwen3.8:27b
# APARTURE_LLM_CONTEXT=100000
```

::: warning Restart after editing
Next.js reads `.env.local` once when the development server starts. Whenever you edit `.env.local` while `npm run dev` is running, stop the server (`Ctrl-C`) and start it again so the new values take effect.
:::

## Quick reference

| Variable                              | Required                  | Read by                                                                      | Default                                                 |
| ------------------------------------- | ------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------- |
| `ACCESS_PASSWORD`                     | Yes                       | Every route in `pages/api/`                                                  | None (unset causes every request to 401)                |
| `CLAUDE_API_KEY`                      | At least one provider key | `lib/daily/askModel.js` for runs, `lib/llm/resolveRouteAuth.js` for podcasts | Anthropic models unavailable if unset                   |
| `OPENAI_API_KEY`                      | At least one provider key | `lib/daily/askModel.js` for runs, `lib/llm/resolveRouteAuth.js` for podcasts | OpenAI models unavailable if unset                      |
| `GOOGLE_AI_API_KEY`                   | At least one provider key | `lib/daily/askModel.js` for runs, `lib/llm/resolveRouteAuth.js` for podcasts | Google models unavailable if unset                      |
| `XAI_API_KEY`                         | At least one provider key | `lib/daily/askModel.js` for runs, `lib/llm/resolveRouteAuth.js` for podcasts | xAI models unavailable if unset                         |
| `OPENROUTER_API_KEY`                  | At least one provider key | `lib/daily/askModel.js` for runs, `lib/llm/resolveRouteAuth.js` for podcasts | OpenRouter models unavailable if unset                  |
| `APARTURE_OPENROUTER_MODELS`          | No                        | `pages/api/named-models.js`                                                  | Unset (no extra models in the menus)                    |
| `APARTURE_LLM_URL`                    | For your own server       | `lib/llm/ownServer.js`                                                       | Unset                                                   |
| `APARTURE_LLM_MODELS`                 | For your own server       | `pages/api/named-models.js`                                                  | Unset                                                   |
| `APARTURE_LLM_CONTEXT`                | For your own server       | `lib/llm/ownServer.js`                                                       | Unset                                                   |
| `APARTURE_LLM_KEY`                    | No                        | `lib/llm/ownServer.js`                                                       | Unset                                                   |
| `PORT`                                | No                        | Next.js CLI, from the shell only                                             | `3000`                                                  |
| `NODE_ENV`                            | No                        | `lib/llm/resolveCallModelMode.js` (tests)                                    | `development` (set by Next)                             |
| `ARXIV_CONTACT_EMAIL`                 | No                        | `lib/arxiv/headers.js`                                                       | Unset (no `From` header sent)                           |
| `APARTURE_REPORTS_DIR`                | No                        | `lib/persistence/coldStore.js`                                               | `<cwd>/reports`                                         |
| `APARTURE_MEMORY_DIR`                 | No                        | `lib/memory/folder.js`                                                       | `<cwd>/aparture-memory`                                 |
| `GOOGLE_CLOUD_PROJECT`                | No                        | `lib/notebooklm/googleCredentials.js`                                        | The quota project saved with your `gcloud` sign-in      |
| `GOOGLE_APPLICATION_CREDENTIALS`      | No                        | `lib/notebooklm/googleCredentials.js`                                        | The file `gcloud auth application-default login` writes |
| `ELEVENLABS_API_KEY`                  | No                        | `lib/podcast/speechService.js`, via `lib/llm/resolveRouteAuth.js`            | ElevenLabs' voices unavailable if unset                 |
| `APARTURE_ELEVENLABS_VOICES`          | No                        | `lib/podcast/speechService.js`                                               | `JBFqnCBsd6RMkjVDRZzb,Aw4FAjKCGjjNkVhN1Xmq`             |
| `APARTURE_SPEECH_URL`                 | No                        | `lib/podcast/speechService.js`                                               | Your own speech service unavailable if unset            |
| `APARTURE_SPEECH_KEY`                 | No                        | `lib/podcast/speechService.js`                                               | Unset (no key is sent)                                  |
| `APARTURE_SPEECH_MODEL`               | No                        | `lib/podcast/speechService.js`                                               | `kokoro`                                                |
| `APARTURE_SPEECH_VOICES`              | No                        | `lib/podcast/speechService.js`                                               | `af_heart,am_michael`                                   |
| `APARTURE_TEST_PROMPT_OVERRIDE`       | Test only                 | `lib/notebooklm/buildBundleFiles.js`                                         | Unset                                                   |
| `APARTURE_TEST_CHECK_PROMPT_OVERRIDE` | Test only                 | `pages/api/check-briefing.js`                                                | Unset                                                   |

## Required

### `ACCESS_PASSWORD`

`ACCESS_PASSWORD` gates every API route in the application. The web UI sends this password in the `password` field of the JSON request body on `POST`, `PUT`, and `PATCH` calls, and in the percent-encoded `x-aparture-password` HTTP header on `GET` and `DELETE` calls (keeping the password out of URL query strings so it never appears in server logs or browser history). Each route compares the supplied value against `process.env.ACCESS_PASSWORD` in constant time and returns `401 Invalid password` on a mismatch. The check fails closed: when `ACCESS_PASSWORD` is unset or empty, every request is rejected. After ten wrong passwords in quick succession, the server checks one password per second and answers every other attempt with the same `401`, so wait a few seconds before trying again. The server never sends `ACCESS_PASSWORD` to the browser; the client stores only what the user entered at login.

```bash
ACCESS_PASSWORD=correct-horse-battery-staple
```

A random passphrase of 12 or more characters is well suited for a single-user local or LAN deployment. Because `npm run dev` and `npm start` bind to `127.0.0.1` by default, only the local machine can reach the server unless you pass `npm run dev -- -H 0.0.0.0` to listen on your local network. Do not expose the server directly to the public internet without an external authentication proxy.

The API routes also refuse requests that a page on another website sends through your browser. The server compares the browser's `Sec-Fetch-Site` header, or its `Origin` and `Host` headers, and answers `403` when they show another site. `POST`, `PUT`, and `PATCH` requests must have the `application/json` content type. Scripts that send neither header need the password alone. The comparison cannot recognize a site whose domain name has been pointed at your computer (DNS rebinding), and there the password is the only protection. A reverse proxy must forward the original `Host` or set `X-Forwarded-Host` when it serves the app over plain HTTP.

The [command line](/add-ons/headless-runner) works without `ACCESS_PASSWORD`.

## API keys (at least one required)

Set one provider key or your own model server. You can set several keys and use models of different providers for the steps of a run ([Model selection](/concepts/model-selection)). By default, every step uses the first provider that has a key, in the order Google, Anthropic, OpenAI, xAI, and OpenRouter.

A run checks at its start that every step has a key, and stops with the name of the missing one. The keys stay on the server and are never sent to the browser.

### `CLAUDE_API_KEY`

Anthropic (Claude) API key, prefixed with `sk-ant-api03-`, used for Claude models. See [Anthropic setup](/getting-started/api-keys-anthropic) for account creation and billing details.

```bash
CLAUDE_API_KEY=sk-ant-api03-...
```

### `OPENAI_API_KEY`

OpenAI (GPT) API key, prefixed with `sk-proj-` for project keys (or `sk-` for legacy user keys), used for OpenAI models. See [OpenAI setup](/getting-started/api-keys-openai).

```bash
OPENAI_API_KEY=sk-proj-...
```

### `GOOGLE_AI_API_KEY`

Google AI Studio (Gemini) API key, used for Gemini models. Legacy standard keys start with `AIza` and must be restricted to the Gemini API, while auth keys created in AI Studio since 2026-05-28 work as issued. The variable name is `GOOGLE_AI_API_KEY` (not `GEMINI_API_KEY` or `GOOGLE_API_KEY`). See [Google setup](/getting-started/api-keys-google).

```bash
GOOGLE_AI_API_KEY=your-gemini-api-key
```

### `XAI_API_KEY`

xAI (Grok) API key, prefixed with `xai-`, used for Grok models. See [xAI setup](/getting-started/api-keys-xai).

```bash
XAI_API_KEY=xai-...
```

### `OPENROUTER_API_KEY`

OpenRouter API key, prefixed with `sk-or-`, used for models whose ID starts with `openrouter/`. See [OpenRouter setup](/getting-started/api-keys-openrouter).

```bash
OPENROUTER_API_KEY=sk-or-...
```

## Your own model server

These variables connect Aparture to one server with an OpenAI-compatible API, such as Ollama, LM Studio, or vLLM. [Your own model server](/getting-started/local-models) describes the setup and each variable. The browser cannot set the address, and every call that the browser starts requires `ACCESS_PASSWORD`. Aparture refuses an address that contains a user name or password, so write a key in `APARTURE_LLM_KEY`.

```bash
APARTURE_LLM_URL=http://localhost:11434/v1
APARTURE_LLM_MODELS=qwen3.8:27b
APARTURE_LLM_CONTEXT=100000
```

## Optional

### `APARTURE_OPENROUTER_MODELS`

Extra OpenRouter models to offer in Settings, as OpenRouter writes their names, with commas between names. They need `OPENROUTER_API_KEY`:

```bash
APARTURE_OPENROUTER_MODELS=qwen/qwen4-max,z-ai/glm-5.4
```

### `PORT`

Sets the HTTP port when port `3000` is already in use by another process. The Next.js CLI reads `PORT` from the shell before it loads `.env.local`, so a value in that file has no effect. Pass the port on the command line:

```bash
npm run dev -- -p 3001
```

### `NODE_ENV`

Set automatically by `next dev` (`development`), `next start` (`production`), and `vitest` (`test`), so you do not need to set it in `.env.local`. Only `test` lets a request use recorded model replies in place of real calls.

### `ARXIV_CONTACT_EMAIL`

Contact email address sent in the HTTP `From` header with every request to arXiv, for lists of papers and for the papers themselves. arXiv's API documentation asks automated clients to include a contact address so operations staff can reach the maintainer if traffic patterns cause issues, and arXiv's rate-limit heuristics treat identified clients (especially institutional `.edu` and `.ac.*` addresses) more leniently than anonymous traffic. When `ARXIV_CONTACT_EMAIL` is unset, requests omit the `From` header:

```bash
ARXIV_CONTACT_EMAIL=you@example.edu
```

### `APARTURE_REPORTS_DIR`

The folder for what runs and podcasts leave behind:

- **Runs:** `<APARTURE_REPORTS_DIR>/runs/<date>/` holds the files of a run and its page ([The run's folder](/add-ons/headless-runner#the-run-s-folder)).
- **Podcast episodes:** `<APARTURE_REPORTS_DIR>/episodes/<briefing id>/` holds the script and the recording.
- **Old briefings:** Settings reads `<APARTURE_REPORTS_DIR>/briefings/` and `sessions/` when you copy the data of a version from before December 2026.

When unset, `APARTURE_REPORTS_DIR` defaults to `<cwd>/reports`:

```bash
# .env.local (optional custom storage path)
APARTURE_REPORTS_DIR=/path/to/alternate/reports
```

### `APARTURE_MEMORY_DIR`

The [memory folder](/add-ons/agent-skill#the-memory-folder), with your profile, rules, settings, reactions, and past runs. The app, the command line, and the agent skill can share it. Set the variable when the folder is outside this repository. A `~` at the start stands for your home folder. When unset, the folder is `<cwd>/aparture-memory`:

```bash
APARTURE_MEMORY_DIR=/path/to/aparture-memory
```

### `GOOGLE_CLOUD_PROJECT` and `GOOGLE_APPLICATION_CREDENTIALS`

<span class="ui-action">Send to Gemini Notebook</span> acts through the sign-in that Google's `gcloud` tool keeps on your computer ([Generating a podcast](/add-ons/podcast#send-the-files-with-one-click)). `GOOGLE_CLOUD_PROJECT` selects a different project for the API's quota than the one saved with that sign-in, and `GOOGLE_APPLICATION_CREDENTIALS` points to a different credentials file. The API accepts a personal Google account's sign-in and refuses service accounts. Most setups need neither variable. `CLOUDSDK_CONFIG` is honored when you keep `gcloud`'s configuration folder somewhere else.

### `ELEVENLABS_API_KEY` and `APARTURE_ELEVENLABS_VOICES`

These settings let ElevenLabs voice podcast episodes ([Generating a podcast](/add-ons/podcast#elevenlabs)). `ELEVENLABS_API_KEY` is your ElevenLabs API key. `APARTURE_ELEVENLABS_VOICES` holds two ElevenLabs voice IDs, for host A and host B, separated by a comma. When it is unset, the hosts use the two voices in ElevenLabs' own dialogue example.

### `APARTURE_SPEECH_URL` and its companions

These settings let a speech service of your own voice podcast episodes ([Generating a podcast](/add-ons/podcast#your-own-speech-service)). `APARTURE_SPEECH_URL` is the service's address up to and including `/v1`. `APARTURE_SPEECH_KEY` is its API key, if it needs one. `APARTURE_SPEECH_MODEL` and `APARTURE_SPEECH_VOICES` are its names for the speech model and for the two hosts' voices, separated by a comma.

```bash
APARTURE_SPEECH_URL=http://localhost:8880/v1
```

## Test-only overrides

::: danger Do not set these in a real dev environment
The variables below exist for the Vitest suite, which looks up recorded replies by a hash of the request. In `.env.local` they would replace real prompts.
:::

- **`APARTURE_TEST_PROMPT_OVERRIDE`** replaces the prompts for the files of a podcast bundle.
- **`APARTURE_TEST_CHECK_PROMPT_OVERRIDE`** replaces the prompt of the check of a podcast script.

## File format rules

Follow these formatting rules when editing `.env.local` to avoid parsing errors:

- **UTF-8 encoding without BOM:** Windows Notepad's default `"Save As UTF-8"` prepends a byte-order mark that corrupts the first variable name; save `.env.local` using VS Code or another editor set to UTF-8 without BOM.
- **LF line endings:** Windows CRLF (`\r\n`) line endings can leave a trailing `\r` character attached to a password or API key, causing `401 Invalid password` or provider authentication errors; configure your editor to save `.env*` files with LF (`\n`) line endings.
- **Unquoted values:** Write `KEY=value` without surrounding quotes, because some environment parsers include quote characters as part of the value.
- **Comments at column 0:** Place `# comment` lines on their own line starting at column 0, because inline comments (`KEY=value # note`) are parsed as part of the value string.
- **One variable per line:** Keep every key-value assignment on a single line.

## Security

- `.env.local` is gitignored by default; you can verify that Git ignores it by running `git check-ignore .env.local` (which prints `.env.local` when properly ignored).
- If you ever commit an API key to a Git repository by mistake, revoke and rotate the key immediately in the provider's console because committed secrets persist in Git reflogs and history.

## See also

- [API keys hub](/getting-started/api-keys): Provider comparison and cost estimates.
- [Install](/getting-started/install): Node.js installation and creating `.env.local`.
- [Verify your setup](/getting-started/verify-setup): A free check of the keys and models.
- [Running as an agent skill](/add-ons/agent-skill): The skill reads none of these variables. Its settings are in `config.json` in the memory folder.
- [The command line](/add-ons/headless-runner): The commands of `node bin/aparture.mjs`.
- [Troubleshooting](/reference/troubleshooting): Diagnosing `.env.local` and authentication errors.
