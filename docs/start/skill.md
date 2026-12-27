# Start with the skill

The skill writes your arXiv briefing inside Claude Code, or inside another product that accepts skills. The product's own model does the reading and writing under your subscription, so you need no API key.

You need Git, Python 3.10 or later, and a product that accepts skills, such as [Claude Code](https://code.claude.com/docs/en/overview). The skill installs no packages. Its scripts connect to `arxiv.org` and `oaipmh.arxiv.org`.

## Install it in Claude Code

```bash
git clone https://github.com/joshspeagle/aparture.git
cd aparture
claude
```

Claude Code finds the skill in the repository. Type `my arXiv briefing` to start. To use the skill in any folder, copy `.claude/skills/aparture` to `~/.claude/skills/aparture`. Then start it in the same folder every time, because it looks for your memory folder there.

To update, run `git pull` in the repository, and copy the skill again if you copied it before.

## Install it in the Claude app

1. Get the repository, and make a ZIP file of the skill:

   ::: code-group

   ```bash [macOS, Linux, WSL]
   git clone https://github.com/joshspeagle/aparture.git
   cd aparture/.claude/skills
   zip -r ~/aparture-skill.zip aparture
   ```

   ```powershell [Windows]
   git clone https://github.com/joshspeagle/aparture.git
   cd aparture\.claude\skills
   Compress-Archive -Path aparture -DestinationPath ~\aparture-skill.zip
   ```

   :::

2. In **Settings > Capabilities**, turn on code execution and network access. On a Team or Enterprise plan, an owner also has to allow `arxiv.org` and `oaipmh.arxiv.org`.
3. Upload the ZIP file as a skill. [Claude's help page](https://support.claude.com/en/articles/12512180-use-skills-in-claude) shows where.

A chat keeps no files after it ends, so the skill gives you a ZIP file of its memory folder. Ask for it once more after you react to papers, and attach it to your next chat.

## Install it elsewhere

Some products look for skills in `.agents/skills`, and the repository has a link there to the same folder. Others take a ZIP file as above. Without network access for its scripts, the skill can read arXiv's pages in a browser that the model controls. The scripts cannot check quotes from a paper that was read this way.

`pdftotext`, a program of the Poppler package, is optional. It lets the scripts read papers that arXiv offers only as a PDF.

## Your first briefing {#first-briefing}

1. **Describe your work.** The skill asks what you work on, drafts a profile, and suggests arXiv categories. Correct the draft until it fits.
2. **Let it run.** It grades every paper of the newest arXiv announcement against your profile, and reads up to 12 papers in full.
3. **Read the page.** The briefing says which paper to open first. It explains each paper it read and lists every other paper with the reason it was left out.

<Shot name="briefing" href="/example-briefing.html" alt="The top of an example briefing, with the headline, a summary of the day, and the name of the paper to read." :width="900" :height="785">

An example briefing about invented papers. [Read a briefing and react to it](/use/briefing) explains its parts.

</Shot>

Your profile, the grades, the notes, and your reactions are saved in a folder named `aparture-memory`. Every later run starts from [this folder](/use/memory), so keep it.

## Every day after that

| You say                                 | What happens                                                              |
| --------------------------------------- | ------------------------------------------------------------------------- |
| "My arXiv briefing"                     | A briefing on everything announced since the last one, up to 30 days back |
| "Star 3" or "Skip 7, simulation only"   | The reaction is saved, and later runs see it                              |
| "Why was the Gaia paper left out?"      | The recorded reason                                                       |
| "Read 11 in full"                       | Paper 11 gets notes and a full entry on the page                          |
| "What did I star on streams since May?" | The papers, with their dates                                              |
| "No more simulation-only papers"        | A proposed edit to your profile or rules, made when you agree             |
| "Make a podcast of it"                  | [A ZIP file for Gemini Notebook](/use/podcast), which makes the audio     |

The numbers are the ones beside the papers on the page. The buttons on the page collect your reactions too. <span class="ui-action">Copy for the chat</span> copies them, and you paste them into the chat.

When more than three announcements wait, the skill asks whether to cover all of them or the newest one.

## What has been tried

The skill has run from start to finish on two real arXiv days, with Claude in a cloud session. Automated tests cover its scripts on Linux. It has not been tried as an uploaded ZIP file, on Windows, on a schedule, or in ChatGPT or Gemini. No Gemini Notebook audio has been made from its files yet.

## Next

- [Read a briefing and react to it](/use/briefing)
- [Write your profile and rules](/use/profile)
- [The memory folder](/use/memory)
