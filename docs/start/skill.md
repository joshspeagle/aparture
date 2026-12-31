---
prev: false
next:
  text: Read a briefing and react to it
  link: /use/briefing
---

# Start with the skill

The skill is a folder of instructions and scripts in the open [Agent Skills format](https://agentskills.io), which many coding agents and chat apps read. The model of the product that you use reads the papers and writes your briefing. The work counts toward your plan for that product, so you need no API key.

The product has to run Python 3.10 or later and reach `arxiv.org` and `oaipmh.arxiv.org`. The skill installs no packages. With Node installed, it also finds labels that are cut off in the figures it draws.

## Install it in a terminal or an editor {#install}

Get the repository, and start your product in its folder:

```bash
git clone https://github.com/joshspeagle/aparture.git
cd aparture
```

Then ask for "my arXiv briefing". Products that look for skills in `.agents/skills` or `.claude/skills` find this one by themselves, such as Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, and OpenCode.

- **Call it by name:** Type `/aparture` in Claude Code and Cursor, or `$aparture` in Codex.
- **Allow it:** Gemini CLI asks you before it uses a skill. GitHub Copilot uses skills in agent mode and in its CLI.
- **Allow network access:** Some products block it for commands, or ask each time. Codex blocks it by default, and `codex -c 'sandbox_workspace_write.network_access=true'` allows it for one session.
- **Allow the skill's folder:** The skill keeps your [memory](/use/memory#where) inside its own folder and changes it after every run.
- **Use it from any folder:** Copy `.claude/skills/aparture` into `~/.claude/skills/` for Claude Code, or into `~/.agents/skills/` for the others.
- **Update it:** Run `git pull` in the repository. If you copied the folder, [copy the new files over the old ones](/use/memory#update), because your memory is in that folder.

In the repository, `.agents/skills/aparture` is a link to `.claude/skills/aparture`. Git does not always create this link on Windows. If your product does not find the skill, copy the folder `.claude/skills/aparture` into `.agents/skills/`.

## Install it in a chat app {#chat}

Make a ZIP file of the skill:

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

Then upload it where your app keeps its skills, and allow network access to the two arXiv addresses.

- **ChatGPT:** Open the list of skills, choose **Create**, and then **Upload from your computer**. OpenAI offers skills on its plans for organizations ([OpenAI's help page](https://help.openai.com/en/articles/20001066-skills-in-chatgpt)).
- **Claude:** Turn on code execution under **Settings > Capabilities**, and upload the file under **Plugins** ([Claude's help page](https://support.claude.com/en/articles/12512180-use-skills-in-claude)).
- **Gemini app:** Its skills cannot use the internet ([Google's help page](https://support.google.com/gemini/answer/17094296)), so use the Gemini CLI or [Aparture's own app](/start/app).
- **Other chat apps:** The app has to accept an uploaded skill, run Python, and reach the two arXiv addresses.

The skill keeps your [memory](/use/memory) inside itself. After every run and every review, it gives you the updated skill as one file, `aparture.skill`. [Save it in place of the old one](/use/memory#cloud), because the next chat starts from the skill that you saved last.

## Use it with a local model {#local}

Several coding agents can use a model on your own computer. Ollama describes the setup for [Claude Code](https://docs.ollama.com/integrations/claude-code), [Codex](https://docs.ollama.com/integrations/codex), and [OpenCode](https://docs.ollama.com/integrations/opencode), and LM Studio [does the same](https://lmstudio.ai/docs/integrations) for its server. The skill is installed in the same way.

- **Context:** One conversation holds the skill's instructions, the abstracts, and the text of papers, and one paper takes 30,000 tokens (pieces of words) or more. Ollama recommends at least 64,000 tokens for coding agents. Set a higher limit if your computer has the memory for it.
- **First run:** Start with one arXiv category, and ask for 2 full reads.
- **If the model loses track of the steps:** Use [Aparture's app](/start/app) with the same model. The app sends each step as a separate request and checks the form of every reply, so a small model has less to keep track of.

## Your first briefing {#first-briefing}

1. **Describe your work.** The skill asks what you work on, drafts a profile, and suggests arXiv categories. Correct the draft until it fits.
2. **Let it run.** It grades every paper of the newest arXiv announcement against your profile, and reads up to 12 papers in full.
3. **Read the page.** It names the paper to open first, explains each paper that was read, and lists every other paper with the reason it was left out. The [example briefing](/aparture/example-briefing.html){target="_self"} shows such a page. In a terminal, the page is the file `aparture-<date>.html` in the run's folder, such as `aparture-2026-12-24`, where you started the product.

## Every day after that

| You say                                 | What happens                                                              |
| --------------------------------------- | ------------------------------------------------------------------------- |
| "My arXiv briefing"                     | A briefing on everything announced since the last one, up to 30 days back |
| "Star 6" or "Skip 7, not my topic"      | The reaction is saved, and later runs see it                              |
| "Close this out"                        | Your reactions are saved, and the skill proposes changes to your profile  |
| "Why was the Gaia paper left out?"      | The recorded reason                                                       |
| "Read 8 in full"                        | Paper 8 gets notes and a full entry on the page                           |
| "What did I star on streams since May?" | The papers, with their dates                                              |
| "No more simulation-only papers"        | A proposed edit to your profile or rules, made when you agree             |
| "Read December 24 again"                | A new run over the papers of that day, with a name of its own             |
| "Make a podcast of it"                  | [A ZIP file for Gemini Notebook](/use/podcast), which makes the audio     |

You can also react with the buttons on the page:

<Shot name="briefing-reactions" href="/example-briefing.html" alt="Papers 6 and 7 of the example briefing, each with the buttons Star, Skip, Read it in full, and Note. Paper 6 has a star. Paper 7 is skipped with the reason Not my topic. The bar at the bottom has the button Copy 2." :width="900" :height="810">

Two reactions on the example page. <span class="ui-action">Copy for the chat</span> copies them as text, which you paste into the chat.

</Shot>

When more than three announcements wait, the skill asks whether to cover all of them or only the newest one.

## Papers that the scripts cannot read

- **PDF only:** Install `pdftotext`, a program of the Poppler package, so that the scripts can read papers that arXiv offers only as a PDF.
- **No network access:** The skill can read arXiv's pages in a browser that the model controls. The scripts cannot check quotes from a paper that was read this way.
- **Declined by the model:** A safety filter can stop a model at an abstract or a paper. The page names such a paper. If your product can give a helper another model, name one in the chat, and ask to keep it as a rule. After the briefing is out, that model can read a paper whose full read was declined. The updated page then says which model did what.
