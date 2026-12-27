# Environment variables

The app and the command line read keys, addresses, and the place of folders from `.env.local` in the repository's root. Git ignores this file. The skill reads none of these variables. Your categories and models are [settings](/details/settings) in the memory folder.

You need `ACCESS_PASSWORD` for the app, and a provider's key or your own model server for a run.

## All variables

| Variable                                                                                        | What it sets                                                                      | Default                         |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------- |
| `ACCESS_PASSWORD`                                                                               | The password of the app. Without it, every login fails                            | None                            |
| `GOOGLE_AI_API_KEY`, `CLAUDE_API_KEY`, `OPENAI_API_KEY`, `XAI_API_KEY`, `OPENROUTER_API_KEY`    | The [providers' keys](/start/keys)                                                | None                            |
| `APARTURE_OPENROUTER_MODELS`                                                                    | [More OpenRouter models](/start/keys#openrouter) for the menus                    | None                            |
| `APARTURE_LLM_URL`, `APARTURE_LLM_MODELS`, `APARTURE_LLM_CONTEXT`, `APARTURE_LLM_KEY`           | [Your own model server](/start/own-server)                                        | None                            |
| `APARTURE_MEMORY_DIR`                                                                           | The [memory folder](#aparture-memory-dir)                                         | `aparture-memory`               |
| `APARTURE_REPORTS_DIR`                                                                          | The [folder for runs and episodes](#aparture-reports-dir)                         | `reports`                       |
| `ARXIV_CONTACT_EMAIL`                                                                           | A [contact address](#arxiv-contact-email) for arXiv                               | None                            |
| `ELEVENLABS_API_KEY`, `APARTURE_ELEVENLABS_VOICES`                                              | [ElevenLabs](#podcast-voices) for podcasts                                        | None, two voices                |
| `APARTURE_SPEECH_URL`, `APARTURE_SPEECH_KEY`, `APARTURE_SPEECH_MODEL`, `APARTURE_SPEECH_VOICES` | [Your own speech service](#podcast-voices)                                        | None, Kokoro's model and voices |
| `GOOGLE_CLOUD_PROJECT`, `GOOGLE_APPLICATION_CREDENTIALS`                                        | The project and sign-in for [sending files to Gemini Notebook](/use/podcast#send) | Those of `gcloud`               |

Folders without a leading `/` count from the repository's root.

## How to write the file {#file-rules}

```bash
# A comment on a line of its own
ACCESS_PASSWORD=correct-horse-battery-staple
GOOGLE_AI_API_KEY=your-key
```

- **One variable on each line,** without spaces around `=`.
- **No `$` and no `#` in a password.** The app drops a `$` and the letters after it, even inside quotes, and cuts a value without quotes at `#`.
- **UTF-8 without a byte-order mark,** which some editors on Windows add at the start of a file. The command line cannot read the first variable of such a file.

`npm run dev` reads the changed file by itself. If you run the built app instead (`npm run build`, then `npm start`), stop it and start it again.

If a key was ever committed to a repository, revoke it at the provider, because Git keeps old versions.

## The password and who can reach the app {#access-password}

`npm run dev` and `npm start` accept connections only from your own computer. To open the app from another device in your network, start it with `npm run dev -- -H 0.0.0.0`, and choose a long password first. Do not put the app on the public internet without another login in front of it.

The browser sends the password with every request, and the server never sends it back. After ten wrong passwords in quick succession, the server checks one a second and refuses the rest. The keys stay on the server.

The server refuses requests that another website sends through your browser. A reverse proxy has to forward the original `Host`, or set `X-Forwarded-Host`. This check cannot recognize a site whose domain name was pointed at your computer, and there the password is the only protection.

If port 3000 is busy, `npm run dev` takes the next free one and prints its address. To choose one, use `npm run dev -- -p 3001`. A `PORT` in `.env.local` has no effect.

## `APARTURE_MEMORY_DIR` {#aparture-memory-dir}

The [memory folder](/use/memory) that the app and the command line use. Set it to share a folder with the skill, or to keep yours outside the repository. A `~` at the start stands for your home folder.

```bash
APARTURE_MEMORY_DIR=~/aparture-memory
```

## `APARTURE_REPORTS_DIR` {#aparture-reports-dir}

- `runs/<date>/` holds the [files of a run](/details/command-line#run-folder) and its page.
- `episodes/<briefing id>/` holds the script and the recording of an episode.
- `briefings/` and `sessions/` hold data of a version from before December 2026. Settings reads them when you [copy that data](/use/memory#earlier-version).

## `ARXIV_CONTACT_EMAIL` {#arxiv-contact-email}

Aparture sends this address in the `From` header of every request to arXiv, so that arXiv can reach you if your requests cause a problem. arXiv does not require it.

## Voices for podcasts {#podcast-voices}

- **`APARTURE_ELEVENLABS_VOICES`:** Two voice IDs of ElevenLabs, for host A and host B, separated by a comma.
- **`APARTURE_SPEECH_URL`:** The address of your service up to and including `/v1`.
- **`APARTURE_SPEECH_KEY`:** Its key, if it needs one.
- **`APARTURE_SPEECH_MODEL` and `APARTURE_SPEECH_VOICES`:** Its names for the model and for the two voices, separated by a comma. The defaults are `kokoro` and `af_heart,am_michael`.

## Next

- [Start with the app](/start/app)
- [Troubleshooting](/details/troubleshooting)
