# Making the podcast

These files turn one briefing into a podcast in Gemini Notebook (formerly NotebookLM).

1. **Unpack the ZIP file.** Gemini Notebook takes the files one by one.
2. **Add the sources.** Create a notebook at https://notebook.google.com/ and add `briefing.md`, `discussion-guide.md`, and every file in `papers/`. Leave out this file and `focus-prompt.txt`.
3. **Customize the audio.** In the **Studio** panel, choose **Audio Overview** and open its customization options. Paste all of `focus-prompt.txt` into the text box. If a length is offered, choose **{{notebookOption}}**, which fits a {{label}} episode of about {{range}}. Then generate.

`discussion-guide.md` is the plan of the episode. You can edit it before you add it, for example to leave out a paper.
