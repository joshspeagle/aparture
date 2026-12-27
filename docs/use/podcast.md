# Make a podcast

Aparture can turn a finished briefing into an episode in which two hosts talk through the day's papers. By default it prepares files for [Gemini Notebook](https://notebook.google.com), Google's service that makes such audio from documents. The app can also [voice an episode itself](/details/episodes).

<Fig name="podcast" alt="A briefing with the notes on its papers leads to a plan of the episode. From the plan, the default way makes a ZIP file, which you upload to Gemini Notebook. The other way writes a script and voices it in the app.">

Both ways start from a plan that says which papers to discuss, in which order, and for how long.

</Fig>

No Gemini Notebook audio has been made from the files of the present version yet.

## Make the files

**With the skill:** Ask for "a podcast of this briefing", or of an earlier one by its date. The skill plans the episode, checks the plan against its notes, and gives you a ZIP file.

**In the app:** Open a briefing and click <span class="ui-action">Podcast</span>. Choose a length and a model, and click <span class="ui-action">Generate podcast bundle</span>. This route needs a provider's key and no Google Cloud account. The model reads the notes on every paper twice, so it can take a few minutes. Your provider charges for these calls, and a run's spending limit does not cover them.

<Shot name="app-podcast" alt="The podcast card of the app, with a length, a model, the buttons Generate podcast bundle and Send to Gemini Notebook, and the closed section Made by Aparture." :width="1120" :height="580">

The podcast card opens in place of the briefing.

</Shot>

| Length      | Minutes  | Papers explained |
| ----------- | -------- | ---------------- |
| **Short**   | 5 to 8   | 2 or 3           |
| **Default** | 10 to 15 | 4 to 6           |
| **Long**    | 20 to 30 | 8 to 11          |

A briefing with few papers gives a shorter plan. The paper to open first gets the most time. The plan prefers starred papers. Your rules under **Podcast** apply too.

## Make the audio in Gemini Notebook {#upload}

1. Unzip the archive. Open [notebook.google.com](https://notebook.google.com), sign in, and create a notebook.
2. Upload `briefing.md`, `discussion-guide.md`, and all files in `papers/` as sources.
3. Open the customization options of the **Audio Overview**, paste the text of `focus-prompt.txt`, choose the length that matches yours, and generate the audio.

`INSTRUCTIONS.md` in the archive repeats these steps. Google changes its interface from time to time, so names can differ.

The length that you choose in the notebook decides how long the episode gets. It can differ from the plan.

## What is in the ZIP file

| File                  | What it is for                                                                    |
| --------------------- | --------------------------------------------------------------------------------- |
| `briefing.md`         | The briefing without grades                                                       |
| `discussion-guide.md` | The plan of the episode. You can edit it before you upload it                     |
| `papers/`             | One file for each paper of the themes, with its abstract and notes                |
| `focus-prompt.txt`    | The text to paste. It tells the hosts to follow the plan, and how to open and end |
| `INSTRUCTIONS.md`     | The steps above, for you                                                          |

Your profile, the grades, and your comments on papers are not copied into the files. The briefing and the plan can still mention your work and papers that you starred.

## Send the files with one click {#send}

In the app, <span class="ui-action">Send to Gemini Notebook</span> creates a notebook, adds the files, and shows the prompt with a copy button. Google's interface for this needs a Google Cloud project and a sign-in, which you set up once with the [`gcloud` tool](https://cloud.google.com/sdk/docs/install):

```bash
gcloud services enable notebook.googleapis.com --project=YOUR_PROJECT_ID
gcloud auth application-default login --scopes=https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/notebook
gcloud auth application-default set-quota-project YOUR_PROJECT_ID
```

Sign in with the personal Google account that you use for Gemini Notebook. Google does not accept Workspace accounts for this step, and many university accounts are Workspace accounts. With such an account, upload the files by hand.

`gcloud` keeps the sign-in on your computer, and Aparture reads it when you click the button. The sign-in covers Google Cloud as well, so treat its file like a password. Every click makes a new notebook, and you start the audio there yourself.

## If the episode disappoints

- **It sounds generic:** Check that the text of `focus-prompt.txt` was in the customization box before you generated the audio.
- **A paper is missing:** Star it on the briefing's page, save, and make new files. The plan prefers starred papers. It cannot use a paper from **Nearly made it**, whose text was not read.
- **The length is wrong:** Choose the length in the notebook that matches yours.
- **The files are too many for the notebook:** Upload only `briefing.md` and `discussion-guide.md`.

[Troubleshooting](/details/troubleshooting#podcasts) lists the messages of the podcast card.

## Next

- [Episodes voiced in the app](/details/episodes)
- [Change Aparture's instructions](/details/prompts#podcasts)
