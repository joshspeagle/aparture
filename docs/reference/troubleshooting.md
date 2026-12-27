# Troubleshooting

Look for the message in the table, or go to the section for the moment at which something failed. If your problem is not here, [open an issue on GitHub](https://github.com/joshspeagle/aparture/issues) with the message and the last lines of the run's `log.txt`. Remove any API key first.

| Message or symptom                                                      | Where to look                                                                 |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `npm install` fails with `gyp ERR!` or `EACCES`                         | [npm install failures](#npm-install-failures)                                 |
| `Error: listen EADDRINUSE :::3000`                                      | [Port 3000 already in use](#port-3000-already-in-use)                         |
| The app loads on this computer and not on another device                | [Reaching the app from another device](#reaching-the-app-from-another-device) |
| `Invalid password`                                                      | [ACCESS_PASSWORD mismatch](#access-password-mismatch)                         |
| Changes in `.env.local` have no effect                                  | [`.env.local` not loading](#env-local-not-loading)                            |
| `No provider has a key`, `… needs … in .env.local`, or a provider `401` | [API key format issues](#api-key-format-issues)                               |
| <span class="ui-action">Start a run</span> cannot be clicked            | [A run does not start](#a-run-does-not-start)                                 |
| `The run … is still going`                                              | [A run does not start](#a-run-does-not-start)                                 |
| `The next call could pass the limit`                                    | [The spending limit](#the-spending-limit)                                     |
| `arXiv … rate limit: exhausted 3 retries`                               | [arXiv rate limits](#arxiv-rate-limits)                                       |
| `arXiv has no readable text of it`                                      | [Papers without a text](#papers-without-a-text)                               |
| `rate limited (429)` or `overloaded (529)`                              | [Provider rate limits](#provider-rate-limits)                                 |
| `You exceeded your current quota`, `402`, or `403`                      | [Exhausted quotas](#exhausted-quotas)                                         |
| `… declined this request`                                               | [Declined content](#declined-content)                                         |
| `no reply within 20 minutes`, or `the reply was cut off`                | [Replies that fail](#replies-that-fail)                                       |
| `This page was made from another template`                              | [The briefing's page](#the-briefing-s-page)                                   |
| `… has changed since you opened it`                                     | [The memory folder](#the-memory-folder)                                       |

---

## Install-time issues

### Node version too old

Aparture requires Node.js 22 or newer (enforced by `engines` in `package.json`, with CI testing Node 22 and Node 24; Node 20 reached end of life on 2026-04-30):

```bash
node -v   # should print v22.x.x
npm -v    # should print 10.x or 11.x
```

If `node -v` reports an older release, install Node 22 using `nvm` (on macOS, Linux, or WSL2) or `fnm` (on native Windows) following the [Install guide](/getting-started/install).

### npm install failures

- **Permission errors** (`EACCES`, `"permission denied writing to /usr/local/lib/node_modules"`): Node is installed in a system directory requiring root privileges. Install Node through `nvm` so global and project packages live inside `~/.nvm/` under your user account.
- **Corporate proxy or custom registry errors** (`ECONNRESET`, `ETIMEDOUT`): Configure `npm` to route requests through your proxy:

  ```bash
  npm config set proxy http://your-proxy:port
  npm config set https-proxy http://your-proxy:port
  # If your organization uses an internal registry:
  npm config set registry https://your-registry/
  ```

- **Corrupted npm cache** (intermittent install errors that fail to reproduce cleanly):

  ```bash
  npm cache clean --force
  rm -rf node_modules package-lock.json
  npm install
  ```

- **Native module build errors** (`gyp ERR!`, `not found: python`): Transitive native dependencies require Python and a C++ compiler toolchain:
  - **macOS:** Run `xcode-select --install` and `brew install python@3.12`.
  - **Linux:** Run `sudo apt install -y build-essential` (or your distribution's equivalent package group).
  - **Windows native:** Install the Visual Studio Build Tools with the C++ workload enabled.
- **Missing rolldown native binding (ARM64 only):** When `npm test` fails with `Cannot find module '@rolldown/binding-linux-arm64-gnu'` (or `win32-arm64-msvc` / `darwin-arm64`), npm's optional-dependency resolver skipped the platform binary for Vitest's `rolldown` bundler ([npm/cli#4828](https://github.com/npm/cli/issues/4828)). `npm run dev` is unaffected, and you can install the binding directly:

  ```bash
  # Direct fix for Linux ARM64 (substitute your platform slug if different):
  npm install --no-save @rolldown/binding-linux-arm64-gnu

  # Or reinstall from scratch:
  rm -rf node_modules package-lock.json && npm install
  ```

---

## First-launch issues

### Port 3000 already in use

```
Error: listen EADDRINUSE: address already in use :::3000
```

Another `next dev` process or local service is already listening on port `3000`:

```bash
# macOS / Linux / WSL2
lsof -i :3000

# Windows PowerShell
netstat -ano | findstr :3000
```

Stop the existing process, or start Aparture on another port with `npm run dev -- -p 3001`.

### Reaching the app from another device

Because `npm run dev` and `npm start` bind to `127.0.0.1` by default, only the local machine can connect. To access the interface from another device on your local network, bind to all interfaces:

```bash
npm run dev -- -H 0.0.0.0
```

Then open `http://<this-machine-ip>:3000` from the other device. Because any device on the local network can reach the login prompt, set a strong `ACCESS_PASSWORD` in `.env.local` first, and never expose this port directly to the public internet.

### `.env.local` not loading

Next.js reads `.env.local` once when `npm run dev` starts, so edits made while the server is running do not take effect until you restart the server.

::: warning Always restart after editing `.env.local`
Press `Ctrl-C` in the terminal running `npm run dev` and run `npm run dev` again after saving changes to `.env.local`.
:::

Verify that your `.env.local` file meets these requirements:

- Located in the repository root alongside `package.json`.
- Named `.env.local` exactly (not `.env`, `.env.development`, or `.env.prod`).
- Saved as UTF-8 without BOM, with LF line endings and unquoted values ([Environment → File format rules](/reference/environment#file-format-rules)).

You can test whether Node parses `.env.local` cleanly by running:

```bash
# From the project root
node --env-file=.env.local -e "console.log(process.env.CLAUDE_API_KEY?.slice(0, 10))"
```

If that command prints the first 10 characters of your key, the file is in the right place and form. If it prints `undefined`, check the filename, path, and variable spelling.

### ACCESS_PASSWORD mismatch

When every API request returns `401 Invalid password` immediately after logging in, check for these causes:

1. **Trailing whitespace:** `ACCESS_PASSWORD=correct-horse ` with a trailing space does not match `correct-horse`. Remove any trailing spaces in `.env.local`.
2. **Windows CRLF line endings:** A trailing `\r` character at the end of the line becomes part of the password on Linux and WSL2. Save `.env.local` with LF line endings.
3. **UTF-8 BOM header:** A byte-order mark at the start of `.env.local` corrupts the first variable name. Save the file as UTF-8 without BOM.
4. **Case sensitivity:** Password comparison is case-sensitive.
5. **Stale server process:** Restart `npm run dev` so the server loads the current value from `.env.local`.

### API key format issues

When a run stops with `… needs <variable> in .env.local`, a podcast stops with `no API key for <provider>`, or the provider answers `401`, either the provider's environment variable is unset in `.env.local` or the key value is invalid.

Check that your key matches the expected variable name and prefix:

| Provider   | Env var              | Prefix                    |
| ---------- | -------------------- | ------------------------- |
| Anthropic  | `CLAUDE_API_KEY`     | `sk-ant-api03-...`        |
| OpenAI     | `OPENAI_API_KEY`     | `sk-proj-...` or `sk-...` |
| Google     | `GOOGLE_AI_API_KEY`  | `AIza...` (standard keys) |
| xAI        | `XAI_API_KEY`        | `xai-...`                 |
| OpenRouter | `OPENROUTER_API_KEY` | `sk-or-...`               |

With [your own server](/getting-started/local-models), `no model server: set APARTURE_LLM_URL` means that `.env.local` holds no address, and `nothing answers at` followed by the address means that the server is not running or listens elsewhere.

Pasting an OAuth token or organization ID instead of an API key causes a `401` error (`400` from xAI). For Google, auth keys issued by AI Studio since 2026-05-28 have another format and work as issued. Older `AIza...` keys labeled **Unrestricted** in AI Studio must be restricted to the Gemini API ([Google setup](/getting-started/api-keys-google#_2-create-an-api-key)). See the provider setup guides for full details: [Anthropic](/getting-started/api-keys-anthropic), [OpenAI](/getting-started/api-keys-openai), [Google](/getting-started/api-keys-google), [xAI](/getting-started/api-keys-xai), and [OpenRouter](/getting-started/api-keys-openrouter).

Click **Check the keys and models, free** in Settings to see the provider's own message ([Verify your setup](/getting-started/verify-setup)).

---

## During a run

A run writes its progress to `log.txt` in its folder under `reports/runs`. The <span class="ui-action">Daily briefing</span> page shows the last lines, and the reason when a run stopped. The terminal with `npm run dev` does not show them, because a run is a process of its own.

A stopped run keeps its work. <span class="ui-action">Go on with this run</span> continues it, and so does the same command with `--run`.

### A run does not start

- **The button is grey:** The page says what is missing. A run needs a profile and at least one arXiv category. The button is also off while another run is going.
- **`The run … is still going`:** One run can work at a time. If you know that it has ended, for example after a power cut, remove the `lock` file that the message names.
- **`config.json names an unknown … model`:** The model was removed from Aparture. Choose another for this step in Settings.
- **`These are not single arXiv categories`:** A category is misspelled, or is a whole archive such as `stat`. Correct it in Settings.
- **`found no new papers`:** arXiv announced nothing new in your categories since the last run. arXiv makes no announcement on Friday and Saturday evenings and on some holidays.

### The spending limit

A run stops when its next call could pass the limit. Raise **Spending limit** on the <span class="ui-action">Daily briefing</span> page, and go on with the run. The money that was spent before counts toward the new limit.

`The limit pays for … of … full reads beside the briefing` means that the run would read fewer than 10 of the chosen papers. Raise the limit, or lower **Papers to read in full, at most** before the next run.

### arXiv rate limits

```
arXiv rate limit: exhausted 3 retries
arXiv OAI-PMH rate limit: exhausted 3 retries
```

arXiv limits the requests from one address. Aparture waits 3 to 5 seconds between requests for lists, and longer after a refusal. When the bulk interface keeps failing, it changes to the search interface, which has stricter limits ([arXiv ingestion](/concepts/arxiv-ingestion)).

Wait 30 to 60 minutes, and start the run again. Check that nothing else on your network sends many requests to arXiv. Set [`ARXIV_CONTACT_EMAIL`](/reference/environment#arxiv-contact-email), so that arXiv can tell who is asking. `node scripts/probe-arxiv.mjs` tests the connection.

`arXiv did not answer` and `arXiv error 503` point to a problem at arXiv or in your network.

### Papers without a text

Aparture reads arXiv's web version of a paper, or the text of its PDF. `arXiv has no readable text of it` means that neither gave enough text. The PDF can be a scan, or arXiv can have sent another page in place of the PDF. The page names these papers under "About this run", and they can still appear with a line from their abstract.

When arXiv cannot be reached for two papers in a row, Aparture asks for no more texts in this run. When it could not be reached for more than half of the papers, the run stops. Go on with it later.

### Provider rate limits

A provider answers `429` for too many requests and `503` or `529` when it is overloaded. Aparture waits for 5 seconds, then twice as long each time, up to 30 seconds. It follows a longer wait that the provider asks for, up to 60 seconds. A call is tried up to five times. After that, the run stops, and you can go on with it later.

If this happens often, use another model for grading or reading, or move to a higher usage tier at the provider.

### Exhausted quotas

A used-up daily quota, an empty balance, a monthly spending limit, or a refused key does not get better during a run, so the run stops at the first such reply. Add credit or billing at the provider, or choose a model of another provider in Settings, and go on with the run.

- **Google:** The free tier has a daily limit that one run can use up ([Free tier](/getting-started/api-keys-google#free-tier)). It resets at midnight Pacific time.
- **OpenAI:** `insufficient_quota` means that the account has no prepaid credit.
- **xAI:** An empty balance is answered with `403`.
- **OpenRouter:** `402` means that the credit does not cover the longest reply that a call may give ([Per-model pricing](/getting-started/api-keys-openrouter#per-model-pricing)).

### Declined content

A provider's safety filter can decline a request. Aparture does not repeat a declined request, because the answer would be the same.

- **While grading:** Aparture splits the group of papers until the declined paper is alone. That paper gets no grade and is named on the page.
- **While reading:** The paper gets no notes and is named on the page.
- **While writing:** The run stops. Choose another model for writing, and go on with the run.

Papers on computer security or biology are declined more often than others.

`claude-fable-5.2` and `claude-opus-5.6` answer every request with HTTP 400 when the organization's data retention is not set to 30 days. Use `claude-opus-5.5` or `claude-sonnet-5.6` there.

### Replies that fail

- **`no reply within 20 minutes`, or `the reply was cut off`:** The call is not repeated in the same form, because it would most likely be billed again for the same result. A group of papers for grading is split into smaller groups.
- **A reply that is empty or not in the right form:** It is asked for once more.
- **`HTTP 413`:** The prompt is too long for the model. With [your own server](/getting-started/local-models#how-aparture-guards-the-context-length), Aparture gives this error itself when the prompt and its reply would not fit.
- **`gave no usable grade`, or `wrote no usable notes`:** The model could not do this step for the first papers, or for more than half of them. Choose another model for the step.

## After a run

### The briefing's page

- **"About this run" names a problem:** A check failed, and the corrections did not solve it. Read this part of the briefing with care. If it happens often, use a stronger model for writing.
- **`This page was made from another template, so it cannot save your reactions here`:** The page comes from your own copy of an older template. Open the file that the message names, or copy the present template and make your changes again ([Settings in the file alone](/using/tuning-the-pipeline#settings-in-the-file-alone)).
- **`Your browser's storage is full`:** Click <span class="ui-action">Save</span> on the page before you leave it.
- **Mathematics looks plain:** The page loads KaTeX from the internet to draw formulas. Without a connection it shows them as simple text.

### The memory folder

- **`… has changed since you opened it`:** Another program, such as the agent skill, changed your profile or rules. Copy your text, reload the page, and make the change again.
- **`… holds other files and no config.json`:** [`APARTURE_MEMORY_DIR`](/reference/environment#aparture-memory-dir) points to a folder that is not a memory folder. Correct it, or empty the folder.
- **`… was made by another version of Aparture`:** The folder has another format, such as an old `aparture-state/`. Use a new folder.
- **A file cannot be written:** Check that you own the memory folder and `reports/`, and that the disk has space.

Problems with podcasts are on [their own page](/add-ons/podcast#common-issues).

---

## Where to file an issue

Report bugs at [GitHub issues](https://github.com/joshspeagle/aparture/issues), and include:

- your operating system and Node version (`node -v`)
- the message, and the last lines of the run's `log.txt`, without API keys
- what you did before it happened
