# Start with the app

The app runs on your own computer and opens in your browser. It sends the papers and your profile to the model provider that you choose, and you pay that provider for each run. If you use Claude Code, [the skill](/start/skill) needs less setup and no API key.

::: warning Not yet run with a real model
This version of the app, from December 2026, passes its automated tests. It has not yet run with a real model, so start with 2 papers and watch what the first run costs.
:::

You need Git, about 1 GB of disk space, and Node.js 22 or later.

## 1. Install Node.js

Check with `node -v` whether you have version 22 or later. If you do not, a version manager installs it without administrator rights.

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

On Windows, add the `fnm env` line to your PowerShell profile (the file that `$PROFILE` names), so that every new terminal finds Node.js.

## 2. Get the app

```bash
git clone https://github.com/joshspeagle/aparture.git
cd aparture
npm install
cp .env.local.example .env.local
```

## 3. Set a password and a key

Open the new file `.env.local` in a text editor. Set a password for the app, and paste the key of one provider:

```bash
ACCESS_PASSWORD=choose-a-password
GOOGLE_AI_API_KEY=your-key
```

[API keys and costs](/start/keys) compares the providers and shows where to get a key. If you have no preference, start with Google, because one key covers every step and the voices for podcasts.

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

## 6. Choose categories and check your key

Open <span class="ui-action">Settings</span>. Every change on this page is saved at once.

1. Under **Papers**, add two or three arXiv categories, such as `stat.ME` and `astro-ph.IM`. If you started from an example, its categories are there already. Replace the ones that do not fit your work.
2. Set **Papers to read in full, at most** to 2 for a first try.
3. Under **Models**, click <span class="ui-action">Check the keys and models, free</span>. Each model gets ✓ or ✗ and a message. The check cannot see whether your account has credit.

## 7. Start a run {#first-run}

Open <span class="ui-action">Daily briefing</span> and click <span class="ui-action">Start a run</span>. Keep the spending limit at \$5. The [planning figures](/start/keys#cost) put a run with 2 full reads and 100 abstracts at no more than \$0.87 to \$2.75, depending on the provider.

<Shot name="app-daily" alt="The Daily briefing page of the app, with the spending limit, two options, the button Start a run, and a list of briefings." :width="1120" :height="790">

The Daily briefing page. Every briefing in your memory folder is in the list, whether the app or the skill wrote it.

</Shot>

Expect a run to take several minutes or more. The models need most of this time, and arXiv asks for 15 seconds between downloads of papers. You can close the tab, and the run continues. If it stops, the page says why, and <span class="ui-action">Go on with this run</span> continues it without paying again for finished steps.

This run counts as the run for its announcement. Its papers are not graded again, so your first full briefing comes with the next arXiv announcement.

## 8. Read the briefing

Click the briefing's headline in the list. [Read a briefing and react to it](/use/briefing) explains the page. Then set the number of papers back to 12 in <span class="ui-action">Settings</span>, and add the rest of your categories.

## Every day after that

Run `npm run dev` in the repository's folder, open the page, and click <span class="ui-action">Start a run</span>. A run covers every announcement since the last one, so a skipped day loses nothing. To make briefings without the page, put the [command line on a schedule](/details/command-line#schedule).

To update the app, stop it, and run `git pull` and `npm install`.

## If you used Aparture before December 2026

Older versions kept your profile and feedback in the browser. Open <span class="ui-action">Settings</span> in the browser that you used, and copy them under **From an earlier version** ([what is copied](/use/memory#earlier-version)).

## If something fails

[Troubleshooting](/details/troubleshooting) lists the messages of the app and the installation. On Windows, `npm install` can take ten minutes when Windows Defender scans every file. In WSL, clone the repository into the Linux file system (such as `~/projects`), because the app starts slowly from `/mnt/c`.

## Next

- [Write your profile and rules](/use/profile)
- [Settings and models](/details/settings)
- [Command line and schedule](/details/command-line)
