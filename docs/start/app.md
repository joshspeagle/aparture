---
prev: false
next:
  text: Read a briefing and react to it
  link: /use/briefing
---

# Start with the app

The app runs on your own computer and opens in your browser. It works with a model provider that you pay for each run, or with a [local model](/start/own-server). If you already use an AI product that accepts skills, [the skill](/start/skill) needs less setup and no API key.

You need Git, about 1 GB of disk space, and Node.js 22.22.2+ (or 24.15.0+, or 26+).

## 1. Install Node.js

Run `node -v` to see your version. If it is below 22, or if Node.js is missing, install it with a version manager (a program that installs Node.js without administrator rights):

::: code-group

```bash [macOS, Linux, WSL]
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
# Open a new terminal, then:
nvm install 22
```

```powershell [Windows]
winget install Schniz.fnm
fnm env --use-on-cd | Out-String | Invoke-Expression
fnm install 22
```

:::

On Windows, open a new terminal after the first line, so that it finds `fnm`. Add the `fnm env` line to your PowerShell profile (the file that `$PROFILE` names), so that every new terminal finds Node.js.

## 2. Get the app

```bash
git clone https://github.com/joshspeagle/aparture.git
cd aparture
npm install
cp .env.local.example .env.local
```

- **WSL (Linux inside Windows):** Clone into the Linux file system, such as `~/projects`, because the app starts slowly from `/mnt/c`.
- **Windows:** `npm install` can take ten minutes when Windows Defender scans every file.

## 3. Set a password and a model

Open the new file `.env.local` in a text editor. Set a password for the app, without the characters `$` and `#`. Then fill in the lines for one model provider or for your own server. The lines for the server have a `#` at the start, which you remove:

::: code-group

```bash [A model provider]
ACCESS_PASSWORD=choose-a-password

# The key of any one of these covers every step of a run.
CLAUDE_API_KEY=
GOOGLE_AI_API_KEY=
OPENAI_API_KEY=
OPENROUTER_API_KEY=
XAI_API_KEY=
```

```bash [Your own server]
ACCESS_PASSWORD=choose-a-password

# These are the values for one model on Ollama.
APARTURE_LLM_URL=http://localhost:11434/v1
APARTURE_LLM_MODELS=qwen3.8:27b
APARTURE_LLM_CONTEXT=100000
```

:::

[Providers, keys, and costs](/start/keys) compares the two ways and shows where to get a key. [Local models and your own server](/start/own-server) explains how to start a server with a context that is long enough, and what the three lines mean. Do this before the next step.

## 4. Start it

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and enter your password. By default, only your own computer can reach the app.

## 5. Describe your work

Open <span class="ui-action">Profile</span>. Every paper is graded against this text, so say what you work on, what you follow outside your own work, and what to leave out. One to four paragraphs are enough.

While the profile is empty, the page offers four examples. <span class="ui-action">Use this one</span> puts an example into the editor. Change it to describe your own work, and click <span class="ui-action">Save</span>.

<Shot name="app-profile" alt="The Profile page of the app. A text box holds a profile about hierarchical Bayesian models for galaxies. Below it are the button Save and a menu of earlier profiles." :width="1120" :height="900">

The Profile page with the profile of the example briefing. The box for your rules is further down the page.

</Shot>

## 6. Choose categories and check your models

Open <span class="ui-action">Settings</span>. Every change on this page is saved at once.

1. Under **Papers**, add two or three [arXiv categories](/use/profile#categories), such as `stat.ME` and `astro-ph.IM`. If you started from an example, its categories are there already. Replace the ones that do not fit your work.
2. Set **Papers to read in full, at most** to 2 for a first try.
3. Under **Models**, keep the models of your provider. With your own server, choose your model in each of the five menus.
4. Click <span class="ui-action">Check the keys and models, free</span>. Each model gets ✓ or ✗ and a message. The check cannot see whether your account has credit.

## 7. Start a run {#first-run}

Aparture grades each paper once. Later runs leave out the papers of this first run, so your first full briefing comes with the next arXiv announcement.

Open <span class="ui-action">Daily briefing</span> and click <span class="ui-action">Start a run</span>. Keep the spending limit at \$5. A run with 2 full reads and 100 abstracts costs about \$0.75 to \$2.50, depending on the provider.

<Shot name="app-daily" alt="The Daily briefing page of the app, with a list of briefings, the spending limit, two options, and the button Start a run." :width="1120" :height="790">

The Daily briefing page. Every briefing in your memory folder is in the list, whether the app or the skill wrote it.

</Shot>

A run takes several minutes or more, because the models need time and arXiv asks for 15 seconds between downloads of papers. A local model can take much longer. You can close the tab, and the run continues. If it stops, the page says why, and <span class="ui-action">Go on with this run</span> continues it without paying again for finished steps.

## 8. Read the briefing

Click the briefing's headline in the list. [Read a briefing and react to it](/use/briefing) explains the page. Then set the number of papers back to 12 in <span class="ui-action">Settings</span> (or to 8 for a local model with a context of 100,000 tokens), and add the rest of your categories. If the grades do not fit your work, [improve your profile](/use/profile).

## Every day after that

Run `npm run dev` in the repository's folder, open the page, and click <span class="ui-action">Start a run</span>. If you skip a day, the next run covers its papers too, up to 30 days back. To get briefings without opening the app, run the [command line on a schedule](/reference/command-line#schedule).

To update the app, stop it, and run `git pull` and `npm install`. If your version is from before December 2026, [copy its data to the memory folder](/reference/troubleshooting#earlier-version) once.

[Troubleshooting](/reference/troubleshooting) lists the messages of the app and the installation.
