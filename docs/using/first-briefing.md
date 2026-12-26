# Your first briefing

A first briefing takes about ten minutes of your time and a run that works in the background. Complete [Install](/getting-started/install) and [API keys](/getting-started/api-keys) before you start.

## 1. Open Aparture

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and enter your `ACCESS_PASSWORD`. The sidebar has three pages:

- <span class="ui-action">Daily briefing</span> starts a run, follows it, and lists your briefings.
- <span class="ui-action">Profile</span> holds your research profile and your rules.
- <span class="ui-action">Settings</span> holds your arXiv categories, the models, and the place of your files.

On a narrow window, the ☰ button in the top bar opens the sidebar.

::: tip If you used Aparture before December 2026
Open <span class="ui-action">Settings</span> in the browser that you used, and copy your profile, feedback, and briefings under **From an earlier version**. The originals stay where they are.
:::

## 2. Write your profile

Open <span class="ui-action">Profile</span>. Every paper is graded against this text, so say what you work on, what you follow outside your own work, and what to leave out. One to four paragraphs are enough.

An empty profile offers four example profiles. <span class="ui-action">Use this one</span> puts an example into the editor. Replace its text with your own, and click <span class="ui-action">Save</span>. Saving an example also sets its arXiv categories when you have not chosen any. [Writing a good profile](/using/writing-a-profile) explains what to include.

## 3. Check the categories and the models

Open <span class="ui-action">Settings</span>. Every change on this page is saved at once.

- **Papers:** Choose your arXiv categories. Two or three are a good start, such as `cs.LG` and `stat.ML`. [arXiv categories](/concepts/arxiv-categories) lists common ones.
- **Models:** Each step uses a model of the first provider that has a key in `.env.local`. Click <span class="ui-action">Check the keys and models, free</span> to test them ([Verify your setup](/getting-started/verify-setup)).

## 4. Start the run

Open <span class="ui-action">Daily briefing</span>, set the spending limit, and click <span class="ui-action">Start a run</span>. The limit is \$5 by default. A first run covers the newest arXiv announcement.

The page shows the last lines of the run's log. A run goes through these steps ([How a run works](/concepts/pipeline)):

1. It fetches the new papers of your categories.
2. A model grades every abstract.
3. A model ranks the best papers and chooses up to 12 to read in full.
4. A model reads each chosen paper and writes notes.
5. A model writes the briefing. Code and two more model calls check it, and the writer corrects it.

arXiv asks for 15 seconds between requests for papers, so the downloads alone take several minutes. The run is a separate process on your computer. You can close the tab, and the run continues.

To choose the papers yourself, tick <span class="ui-action">Let me change the choice of papers</span> before you start. The run then waits after step 3 until you confirm the list.

<span class="ui-action">Stop</span> ends a run once its open model calls have finished. A stopped run keeps its work, and <span class="ui-action">Go on with this run</span> continues it.

## 5. Read the briefing

A finished briefing appears in the list on the same page. Click its headline to open it. [Reading a briefing](/using/reading-a-briefing) explains each part of the page.

Star the papers that were worth your time, and skip the ones that were not. Then click <span class="ui-action">Save</span> at the bottom of the page. The next runs use these reactions ([Giving feedback](/using/giving-feedback)).

## Next

- [Reading a briefing](/using/reading-a-briefing)
- [Writing a good profile](/using/writing-a-profile)
- [Troubleshooting](/reference/troubleshooting), if the run stopped with a message
