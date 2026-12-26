# Generating a podcast

Aparture can turn a finished briefing into a two-host audio conversation about the day's papers. The <span class="ui-action">Podcast</span> card below each briefing packages it for Google's [Gemini Notebook](https://notebook.google.com) by default. Aparture can also write and voice an episode itself. Both start from the same kind of plan, and the [agent skill](/add-ons/agent-skill) makes the same files from its own briefings.

| Route                                 | What happens                                                                                                                                                                                                                            | What you need                                                                                              |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Made in Gemini Notebook** (default) | Aparture plans the episode and packs the plan, the briefing, and the paper reports as sources. Gemini Notebook's hosts follow the plan.                                                                                                 | A Google account. The notebook's audio is included in it, and you start the audio yourself in the browser. |
| **Made by Aparture**                  | A model plans, writes, and edits a script, the claims check audits it against the papers, and Google's speech models or [a service you choose](#voices-from-another-service) voice it. The episode plays on the card with its chapters. | `GOOGLE_AI_API_KEY`, with speech billed to your Google account, or another speech service.                 |

## Is this worth setting up?

The podcast workflow is an optional add-on, and many researchers rely solely on the written briefing. Generating audio provides value when you want to review the day's papers while commuting or exercising, when spoken dialogue helps you retain high-level structure before opening a PDF, or when you want to share a digestible overview with a collaborator. If you prefer reading directly at your desk, you can skip this workflow entirely.

## Choosing a length and a model

Both routes share two settings at the top of the card:

- **Length:** Select **Short** (approximately 5–8 minutes), **Default** (approximately 10–15 minutes), or **Long** (approximately 20–30 minutes). **Short** explains 2–3 papers in 1–2 themes, **Default** 4–6 papers in 2–3 themes, and **Long** 8–11 papers in 3–4 themes, or fewer on a small day. Each paper gets one to two minutes, so a longer episode covers more of the briefing. The lead paper, which is the one to open, gets 2 to 5 minutes. A starred paper that doesn't fit gets one line.
- **Model:** Choose the text model that writes the notebook's `discussion-guide.md` or the episode script (the same list as in Settings, defaulting to `gemini-helium`). Because planning an episode is a cross-paper synthesis task, select a capable synthesis model ([Model selection](/concepts/model-selection)).

Editorial notes with the **Podcast** scope reach both routes ([Editorial notes](/using/writing-a-profile#editorial-notes)). Both also need a briefing that was saved with its papers, so a dry run's briefing can't become a podcast.

## Made in Gemini Notebook

Download the files and upload them yourself, or have Aparture send them after a one-time setup.

### Download the bundle

<span class="ui-action">Generate podcast bundle</span> downloads a ZIP archive named `aparture-notebooklm-YYYY-MM-DD.zip` and needs no Google Cloud setup. The model reads every paper report twice, first to plan the episode and then to check the plan against the reports, so it can take a few minutes.

| File                  | Purpose                                                                                                                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INSTRUCTIONS.md`     | Step-by-step upload instructions for Gemini Notebook. Keep this file locally for reference and do not upload it as a notebook source.                                                                           |
| `briefing.md`         | The complete written briefing (executive summary, thematic arguments, and paper cards) as a single Markdown source, without scores.                                                                             |
| `discussion-guide.md` | The plan of the episode, written from the briefing, the paper reports, your profile, and your stars. It holds the opening, the themes with their papers in order, what to say about each paper, and the ending. |
| `papers/NN-*.md`      | One file for each paper in the briefing, with its authors, abstract, and Stage 4 full-PDF technical report. `NN` is the paper's place in the briefing.                                                          |
| `focus-prompt.txt`    | The customization prompt that you paste into Gemini Notebook's audio-overview instructions box to control emphasis, technical depth, and pacing.                                                                |

Because every file in the archive is plain Markdown or text, you can inspect or edit the bundle before uploading it. Scores, your profile, and your comments on papers are not copied into it. The plan and the briefing are written with your profile and comments in view, so they can mention your work.

### Uploading by hand

1. Unzip the downloaded archive on your machine, as Gemini Notebook accepts individual files rather than ZIP archives.
2. Open [notebook.google.com](https://notebook.google.com) and sign in with your Google account.
3. Create a new notebook.
4. In the Sources panel, select **Add source → Upload files** and upload `briefing.md`, `discussion-guide.md`, and all files under `papers/`.
5. Leave `focus-prompt.txt` and `INSTRUCTIONS.md` out of the uploaded sources, because `focus-prompt.txt` is pasted into the audio customization box in Step 8 and `INSTRUCTIONS.md` is for your own reference.
6. Wait a few seconds for Gemini Notebook to index the uploaded Markdown files.
7. In the **Studio** panel, choose <span class="ui-action">Audio Overview</span> and open its customization options.
8. Paste the full contents of `focus-prompt.txt` into the customization text box. If a length option is offered, select the one that matches your preset (**Shorter**, **Default**, or **Longer**).
9. Generate the audio. Gemini Notebook renders the audio overview in a few minutes depending on server queue depth, after which you can listen in your browser, download the audio file, or share the notebook link.

::: info Gemini Notebook UI changes
Google updates the Gemini Notebook interface periodically. Button labels and panel locations may differ from the steps above.
:::

::: warning The notebook decides the final length
Gemini Notebook's built-in duration selector (**Shorter**, **Default**, **Longer**) is the primary pacing setting for the generated audio and takes precedence over minute targets written in the focus prompt. Always pair your Aparture preset with the matching duration selector in Gemini Notebook, and expect roughly $\pm 30\%$ variation in final runtime. The focus prompt tells the hosts to leave out the last papers of the plan when time runs short, and to keep the depth of the others.
:::

### What the focus prompt does

The generated `focus-prompt.txt` asks for a guided tour of the briefing, in the format that Aparture's own episodes have. It specifies:

- Which source to follow: the plan in `discussion-guide.md`, which has already chosen the papers.
- How long to spend on each paper, scaled to your selected length preset.
- How to open and how to end: with the paper to open tonight, and with what to open, what to know about, and what to let go.
- What to say about each paper: why it matters, how the idea works, one number with its condition, the main doubt, and who should read it.
- How to name papers: by first author and subject. The hosts leave out arXiv numbers, which are in the briefing.
- Your podcast editorial notes.

Because `focus-prompt.txt` is tailored to the specific briefing and length preset at bundle-generation time, you can paste it directly without manual edits.

### Send the files with one click

<span class="ui-action">Send to Gemini Notebook</span> creates a notebook named after the briefing's date, adds every source file to it, and shows the focus prompt with a copy button. It needs a one-time setup with Google's [`gcloud` command-line tool](https://cloud.google.com/sdk/docs/install), because Google's API requires a Google Cloud project and a sign-in:

1. Create or choose a Google Cloud project, and turn the API on in it:

   ```bash
   gcloud services enable notebook.googleapis.com --project=YOUR_PROJECT_ID
   ```

2. Sign in with the personal Google account you use for Gemini Notebook:

   ```bash
   gcloud auth application-default login --scopes=https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/notebook
   gcloud auth application-default set-quota-project YOUR_PROJECT_ID
   ```

`gcloud` keeps this sign-in on your computer, and Aparture reads it at the moment you click the button. Aparture stores no Google password or token. The command is the one in Google's own API guide. It covers Google Cloud as well as Gemini Notebook, so treat the saved file like a password.

::: warning Personal accounts only
Google's API accepts personal Google accounts and refuses Google Workspace accounts, which include most university accounts. With a Workspace account, download the bundle and upload it by hand. The API is in public preview, so its behavior can change.
:::

After the files arrive, open the notebook at [notebook.google.com](https://notebook.google.com) and continue from step 6 of [Uploading by hand](#uploading-by-hand). Every click creates a new notebook, because the API cannot delete or replace an earlier one. The API can't start an Audio Overview or return its audio either.

## Made by Aparture

1. Open **Made by Aparture** at the bottom of the card, then choose a speech model and, for Google's, a voice for each host. The card remembers these choices in your browser and estimates what the episode will cost.
2. Click <span class="ui-action">Make episode</span>. Aparture writes the script, checks it, and voices it one chapter at a time. Keep the page open until the last chapter is done.
3. Play the episode on the card, click a chapter's time to jump to it, or download the recording as a WAV file (about 29 MB for ten minutes).

### How the script is written

The model you selected works on the script in three steps, and each step reads your research profile, the briefing, and the full reports:

1. **Plan:** An editor turns the briefing into a spoken route: an opening, the day's themes, and an ending that says what to open and what to skip. The lead paper gets the most time.
2. **Write:** A writer turns the plan into a conversation. Host A explains how each paper works. Host B has read the papers too, works out what follows from them, and argues about what they are worth.
3. **Edit:** A producer lists the lines that are wrong, dense, or hard to follow by ear, and rewrites them.

The hosts can pause, laugh, and react briefly. The transcript shows a reaction in parentheses, leaves out the sounds, and links each paper that the hosts discuss.

### What is checked before anything is voiced

Two checks run on every script, because a listener cannot see a citation or a flag:

- **Form:** Code confirms that every paper mentioned belongs to the briefing, that each chapter fits one speech request, and that the text contains only what a voice can read aloud. The producer gets a list of any problems in the draft. An edit that still has TeX, symbols, web addresses, or unknown papers, or is far from the length you chose, is edited once more, and Aparture keeps the latest version that passes.
- **Claims:** The same hallucination check that audits the briefing compares the script with each paper's abstract and full report ([Briefing anatomy](/concepts/briefing-anatomy)). It is told that host B may guess before host A gives the result, so a guess that is then corrected is not treated as a claim. Every other number needs support in the sources.

Aparture voices the script straight away when the claims check returns <span class="verdict is-yes">NO</span> or <span class="verdict is-maybe">MAYBE</span> and the length is right. It holds the script on the card when the check finds unsupported claims, when the check or the edit cannot run, or when the script is far from the length you chose. Read the held script, then click <span class="ui-action">Voice this script</span> to go ahead or <span class="ui-action">Make episode</span> to write a new one. Any claims the check flagged stay listed with the transcript.

### Voices from another service

Google's voices are the default. You can also set up ElevenLabs, a service of your own, or both, and choose between them for each episode with <span class="ui-action">Speech model</span> on the card. The text of the script goes to the service you choose.

#### ElevenLabs

1. Create an API key in your [ElevenLabs](https://elevenlabs.io) account.
2. Add it to `.env.local`, and restart Aparture:

   ```bash
   ELEVENLABS_API_KEY=your-elevenlabs-api-key
   ```

3. On the card, set the speech model to **ElevenLabs Eleven v3**.

To change the voices, set `APARTURE_ELEVENLABS_VOICES` to two ElevenLabs voice IDs, for host A and host B ([Environment variables](/reference/environment#elevenlabs-api-key-and-aparture-elevenlabs-voices)).

ElevenLabs voices both hosts together, up to 2,000 characters at a time. Aparture sends each chapter in as few requests as fit and joins them with a short gap. The pauses and laughs in the script are performed, and the short reactions are left out.

#### Your own speech service

Aparture can use any service that accepts requests in the format of [OpenAI's speech API](https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create) and returns raw PCM audio (24 kHz, 16-bit, mono), which includes several hosted services and models that run on your own computer.

[Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) is a small open model that runs without a graphics card, and voicing with it is free. To set it up with [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI):

1. Start the server with Docker:

   ```bash
   docker run -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest
   ```

2. Add its address to `.env.local`, and restart Aparture:

   ```bash
   APARTURE_SPEECH_URL=http://localhost:8880/v1
   ```

3. On the card, set the speech model to **Your own speech service**.

For another service, also set `APARTURE_SPEECH_MODEL`, `APARTURE_SPEECH_VOICES`, and `APARTURE_SPEECH_KEY` ([Environment variables](/reference/environment#aparture-speech-url-and-its-companions)).

These services read one line in one voice, so Aparture asks for each line separately and joins them with a short gap. Google's models read a whole chapter as a conversation. With your own service, the pauses, laughs, and short reactions in the script are left out, and the hosts sound less aware of each other.

### Cost

Google bills speech by the length of the audio. `gemini-3.8-flash-tts` costs about \$0.027 per minute and `gemini-3.8-flash-lite-tts` about \$0.018 per minute from January 1, 2027, and half of that until then (prices checked 2026-12-25). ElevenLabs bills Eleven v3 by the length of the text, at \$0.08 per 1,000 characters, which is about \$0.07 per minute (checked 2026-12-25). The script and its check are billed by the text model you selected. The card gives no estimate for an OpenRouter model that you named in `.env.local`, and counts a model on your own server as \$0. With your own speech service, the card estimates the cost of the script alone.

Aparture saves the checked script and each voiced chapter as they are finished. With another speech service, it saves the audio of every request. If a request fails or you close the page, open the briefing again and click <span class="ui-action">Voice this script</span>: chapters that are already saved are not billed again, and the rest are voiced with the voices the episode started with. If you switch an unfinished episode to another speech service, or change that service's settings, it is voiced there from the first chapter.

### Where episodes are kept

Each episode is saved in `reports/episodes/<briefing id>/` as `episode.wav` and `episode.json`, and it appears on the card whenever you open that briefing. Making the episode again replaces the earlier recording. Aparture never deletes episodes otherwise, so remove old folders by hand when you want the space back.

## Tuning podcast style

These files control how episodes are structured and how they sound. See [Reference: prompts](/reference/prompts) for a complete overview of all prompt templates and builders.

### The shared format: `.claude/skills/aparture/podcast/`

Both routes and the agent skill read these files, so an edit changes all of them:

- **`format.md`:** what an episode is, including the listener, the two hosts, what they may claim, how they speak, and what a voice can't read
- **`plan.md`:** the parts of an episode, how papers are chosen, and how much time each one gets
- **`plan-check.md`:** the faults that are looked for in the notebook's plan
- **`script.md`:** how the conversation should sound, with an example
- **`edit.md`:** the problems the producer looks for in a script
- **`focus-prompt.txt` and `instructions.md`:** the two files of the bundle that are for you
- **`lengths.json`:** the minutes, the number of themes and papers, and the lead paper's time for each preset

The server reads the texts from disk on every call, so edits take effect on the next podcast. Restart `npm run dev` after you change `lengths.json`.

### `prompts/`: what only the web application adds

The `podcast-*.md` and `notebooklm-*.md` files add the sources, the sounds that Aparture's voices know, and the form of each reply ([Reference: prompts](/reference/prompts)).

Keep the `[[arXiv ID]]` convention, because code turns those marks into links in the transcript and leaves them out of the speech. A sound other than the ones in `podcast-sounds.md` is refused until you add it to `lib/podcast/marks.js`.

## Common issues

- **`The Gemini Notebook API is off in your Google Cloud project`:** Run the `gcloud services enable` command above and wait a few minutes for it to take effect.
- **Google shows `This app is blocked` during the `gcloud` sign-in:** Your account may not accept the default sign-in for this permission. Google's guide to [Application Default Credentials](https://cloud.google.com/docs/authentication/troubleshoot-adc) describes signing in with your own OAuth client through `--client-id-file`. The ZIP bundle works without any of this.
- **The audio sounds generic:** Confirm that you opened the customization options in Gemini Notebook and pasted the contents of `focus-prompt.txt` into the instructions box before generating audio.
- **The hosts skip a paper you wanted covered:** Shorter length presets leave out lower-ranked papers to fit the time budget. Star the paper on the briefing view and make the bundle again, because the plan names every starred paper, at least in one line.
- **A notebook episode's length differs from your target:** Verify that the duration option selected in Gemini Notebook (**Shorter**, **Default**, or **Longer**) matches the preset you chose in Aparture.
- **The hosts spend the opening minute on banter:** `focus-prompt.txt` asks them to start with the day's main result, and Gemini Notebook can still put a greeting before it.
- **Gemini Notebook hits a source limit or truncates:** On very large runs, upload only `briefing.md` and `discussion-guide.md` so the source set stays compact.
- **Bundle generation takes a long time:** The plan and its check each read every paper report. Switching `notebookLMModel` to a faster model (such as `claude-haiku-5.5` or `gpt-6-luna`) shortens both.
- **`no API key for google`:** Google's voices need its key whichever text model writes the script. Set `GOOGLE_AI_API_KEY` in `.env.local` and restart the server, or choose another speech service.
- **`no API key for elevenlabs`:** Set `ELEVENLABS_API_KEY` in `.env.local` and restart the server, or choose another speech model.
- **`speech-service: nothing answers at`:** Start the service, or correct its address in `APARTURE_SPEECH_URL` and restart Aparture.
- **`speech-service: Not Found`:** Confirm that `APARTURE_SPEECH_URL` ends in `/v1`, or in whatever comes before `/audio/speech` in the service's own documentation.
- **Voicing stops with a quota message from Google:** Google limits how many speech requests a project can make per day. Finished chapters are saved, so click <span class="ui-action">Voice this script</span> after the limit resets at midnight Pacific time.
- **A name or symbol is read badly:** Add an editorial note with the **Podcast** scope that says how to pronounce it, and make the episode again.

## Next

- [Reading a briefing](/using/reading-a-briefing): Learn how briefing themes and stars shape the upstream input to the podcast bundle.
- [Tuning the pipeline](/using/tuning-the-pipeline): Adjust scoring thresholds and model slots that determine which papers reach the briefing.
- [Reference: prompts](/reference/prompts): Inspect every prompt template Aparture uses, including the podcast's shared files.
