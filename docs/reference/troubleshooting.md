# Troubleshooting

Search this page for a few words of the message. `…` stands for the part that differs. If yours is not here, [open an issue on GitHub](https://github.com/joshspeagle/aparture/issues) with the message and the last lines of the run's `log.txt`, and remove any key first.

Once the app runs, start with <span class="ui-action">Check the keys and models, free</span> in Settings. It shows the provider's own message for each model.

## Installing and starting

| Message or symptom                                   | What to do                                                                                                                                                                 |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm install` fails with `EACCES`                    | Node.js is in a system folder. Install it [with a version manager](/start/app#_1-install-node-js).                                                                         |
| `npm install` fails with `gyp ERR!`                  | Install a C++ compiler: `xcode-select --install` on macOS, `sudo apt install build-essential` on Ubuntu, or the Visual Studio Build Tools on Windows.                      |
| `npm install` fails with `ECONNRESET` or `ETIMEDOUT` | Your network may need a proxy: `npm config set https-proxy http://your-proxy:port`.                                                                                        |
| `npm install` fails with `ENAMETOOLONG` on Windows   | Run `git config --global core.longpaths true`, and turn on [long paths in Windows](https://learn.microsoft.com/windows/win32/fileio/maximum-file-path-limitation).         |
| PowerShell says that running scripts is disabled     | Allow your own scripts for your account: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.                                                                            |
| The app does not open at port 3000                   | Another program uses the port. The terminal shows the address that the app took.                                                                                           |
| The app starts slowly in WSL                         | Move the repository from `/mnt/c` into the Linux file system, such as `~/projects`.                                                                                        |
| `Invalid password`                                   | Compare what you type with `ACCESS_PASSWORD`. A `$` or `#` in it [changes the password](/reference/environment#file-rules). After several wrong tries, wait a few seconds. |
| The app does not open on another device              | It accepts connections only from your own computer ([how to change this](/reference/environment#access-password)).                                                         |

## Starting a run

| Message or symptom                                               | What to do                                                                                                                                                                                                                             |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <span class="ui-action">Start a run</span> cannot be clicked     | The page says what is missing: a profile, or an arXiv category. It is also off while another run is going.                                                                                                                             |
| `No provider has a key in .env.local`                            | [Add a key](/start/keys#add-a-key), or set a model on your own server for every step.                                                                                                                                                  |
| `… needs … in .env.local`                                        | A step uses a model of a provider without a key. Add the key, or choose another model for the step.                                                                                                                                    |
| `config.json names an unknown … model`                           | The model was removed from Aparture. Choose another one for this step in Settings.                                                                                                                                                     |
| `config.json in … is not valid JSON`                             | An edit by hand broke the file. The message names the place of the mistake.                                                                                                                                                            |
| `These are not single arXiv categories`                          | A category is misspelled, or is a whole archive such as `stat`. Correct it in Settings.                                                                                                                                                |
| `The run … is still going`, or `Another process … is working on` | One run can work at a time. If it has ended, for example after a power cut, delete the file that the message names.                                                                                                                    |
| `The run did not start in time`                                  | Reload the page to see whether it started.                                                                                                                                                                                             |
| `found no new papers`                                            | arXiv announced nothing in your categories since the last run. It makes no announcement on Friday and Saturday evenings and on some holidays. Before 06:00 UTC, a run [leaves out](/concepts/papers) the announcement of that evening. |

## During a run

A stopped run keeps its work. Solve the problem and click <span class="ui-action">Go on with this run</span>. The messages of a provider are in its own words, which can differ from the ones here. A run from the command line also prints their HTTP codes. The page shows the last lines of the run's `log.txt`, which is in its folder under `reports/runs`.

### Spending and credit

| Message or symptom                                                                         | What it means, and what to do                                                                                                                 |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `The next call could pass the limit`                                                       | Raise the spending limit. What the run spent before counts toward it.                                                                         |
| `The limit pays for … of … full reads`                                                     | The limit pays for fewer than 10 of the chosen papers. Raise it, or lower the number of papers to read.                                       |
| `You exceeded your current quota`, `Insufficient credits`, or another message about credit | The credit or a daily limit is used up. Add credit at the provider. Google's [free tier](/start/keys#google) resets at midnight Pacific time. |

### arXiv

| Message or symptom                           | What it means, and what to do                                                                                                                       |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `arXiv … rate limit: exhausted 3 retries`    | arXiv refuses more requests from your address for now. Wait 30 to 60 minutes. Check that nothing else in your network sends many requests to arXiv. |
| `arXiv did not answer`, or `arXiv error 503` | arXiv or your network has a problem. Try again later. `node scripts/probe-arxiv.mjs` tests the connection.                                          |
| `OAI failed` and `falling back to Atom`      | Nothing to do. The run uses arXiv's [other interface](/concepts/papers#sources).                                                                    |
| `arXiv has no readable text of it`           | Neither the web version nor the PDF held enough text, as with a scan. The page names the paper.                                                     |

### The model or its provider

| Message or symptom                                                                            | What it means, and what to do                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rate limited (429)`, or `overloaded (529)`                                                   | The provider refused five tries. Go on later, or choose another model for the step.                                                                                                                       |
| `Incorrect API key provided`, `invalid x-api-key`, or another message about the key           | The key is wrong or was revoked. Copy it again. An older Google key also needs a [restriction](/start/keys#google).                                                                                       |
| A message about data retention from Fable 5.2 or Opus 5.6                                     | These models need an organization that [keeps data for 30 days](/start/keys#anthropic).                                                                                                                   |
| `The model … does not exist or you do not have access to it`                                  | Your account has no access to this model. Choose another one.                                                                                                                                             |
| `… declined this request`                                                                     | A safety filter refused the text. A paper that is refused while grading or reading is named on the page, and the run goes on. When the briefing is refused, choose another model for writing.             |
| `no reply within 20 minutes`, or `the reply was cut off`                                      | The call is not repeated in the same form, because it would be billed again. Go on with the run, or choose another model.                                                                                 |
| `gave no usable grade`, or `wrote no usable notes`                                            | The model cannot do this step. Choose another one for it.                                                                                                                                                 |
| `this request needs about … tokens`, or another message about a prompt that is too long       | The prompt is too long for the model. On your own server, raise the [context length](/start/own-server#limits).                                                                                           |
| `the prompt and the reply took … tokens`, or `the model read … tokens of a prompt of about …` | The context length on your own server is shorter than the call needs, or shorter than `APARTURE_LLM_CONTEXT`. Raise it on the [server](/start/own-server#start), and set the variable to the same number. |
| `nothing answers at …`                                                                        | Your model server is not running, or listens at another address.                                                                                                                                          |
| `It ended without a message`                                                                  | The process was killed, for example when the computer went to sleep or ran out of memory. Go on with the run.                                                                                             |

## Reading and saving

| Message or symptom                          | What it means, and what to do                                                                                                                                                                  |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "About this run" names a problem            | A check failed, and the corrections did not solve it. Read this part of the briefing with care. If it happens often, use a stronger model for writing.                                         |
| `This page was made from another template`  | The page comes from an older copy of the layout. Open the file that the message names, or copy the present template and make your [changes](/reference/settings#settings-for-every-run) again. |
| `Your browser's storage is full`            | Click <span class="ui-action">Save</span> on the page before you leave it.                                                                                                                     |
| Mathematics looks plain                     | The page loads KaTeX from the internet to draw formulas, and shows simple text without it.                                                                                                     |
| `… has changed since you opened it`         | Another program, such as the skill, changed your profile or rules. Copy your text, reload the page, and make the change again.                                                                 |
| `The memory folder … is missing`            | The folder that you named has moved, or its drive is not connected. Connect it, or [name the new place](/use/memory#where).                                                                    |
| `… holds other files and no config.json`    | [`APARTURE_MEMORY_DIR`](/reference/environment#aparture-memory-dir) names a folder that is not a memory folder.                                                                                |
| `… was made by another version of Aparture` | The folder has another format, such as an old [`aparture-state`](#earlier-version). Use a new folder.                                                                                          |

## Podcasts {#podcasts}

| Message or symptom                                            | What to do                                                                                                                                                   |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `The Gemini Notebook API is off in your Google Cloud project` | Run the first [`gcloud` command](/use/podcast#send), and wait a few minutes.                                                                                 |
| Google shows `This app is blocked` during the sign-in         | Your account does not accept this sign-in. Download the ZIP file and upload it by hand.                                                                      |
| `no API key for …`                                            | The model of the script, or the speech service, has no key in `.env.local`. Google's voices need Google's key in every case.                                 |
| `speech-service: nothing answers at …`                        | Start your speech service, or correct `APARTURE_SPEECH_URL`.                                                                                                 |
| `speech-service: Not Found`                                   | The address has to end in `/v1`, or in whatever comes before `/audio/speech` in the service's documentation.                                                 |
| Voicing stops with a quota message from Google                | Google limits speech requests for each day. Finished chapters are saved. Click <span class="ui-action">Voice this script</span> after midnight Pacific time. |
| A name is pronounced badly                                    | Add a rule under **Podcast** that says how to pronounce it, and make the episode again.                                                                      |

## The skill

| Symptom                                                                    | What to do                                                                                                                                                             |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The scripts cannot reach arXiv                                             | Allow `arxiv.org` and `oaipmh.arxiv.org` in the product's network settings. Without them, the skill can read arXiv's pages in a browser that the model controls.       |
| It asks what you work on again                                             | It did not find its memory. In a chat app, [save the last file `aparture.skill`](/use/memory#cloud). On your computer, an update may have replaced the skill's folder. |
| It cannot write the memory folder, or asks each time                       | The product lets the agent write only in certain folders, such as the one where you started it. [Allow the memory folder](/use/memory#allow).                          |
| The app says that the memory folder holds other files and no `config.json` | The folder may come from an uploaded skill, which packs it. Use the skill once on this computer, so that it opens its folder.                                          |

## Moving from a version before December 2026 {#earlier-version}

That version of the app kept your profile, notes, and feedback in the browser, and its briefings in `reports/briefings`. Open <span class="ui-action">Settings</span> in the browser that you used. Under **From an earlier version**, click <span class="ui-action">Copy to the memory folder</span>:

- **Profile:** The folder keeps its own profile when the two differ, unless you tick <span class="ui-action">Replace the profile with the one from this browser</span>. The replaced one moves to `profile-history/`.
- **Notes:** They become rules in `learned.md`, up to 12 under each heading.
- **Briefings:** They become runs in the folder. They show their old grade, one number out of 10, in the reason for each paper.
- **Feedback:** Stars, dismissals, comments, and changed verdicts become reactions.

Copying again adds only what is new, and the originals stay where they are.

A folder named `aparture-state` belongs to an older version of the skill. Ask the skill to make a new folder with a copy of your profile, categories, and rules. The old runs and reactions are not converted.
