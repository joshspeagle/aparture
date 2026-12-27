---
prev:
  text: Start with the app
  link: /start/app
next:
  text: Start the app
  link: /start/app#_4-start-it
---

# Local models and your own server

Aparture's app and command line can use a model that runs on your computer, or on a server that you manage, for any step of a run. The skill has [its own instructions for local models](/start/skill#local).

The app works with programs that offer an OpenAI-compatible server, such as [Ollama](https://ollama.com), [LM Studio](https://lmstudio.ai), and [vLLM](https://docs.vllm.ai). A rented server or a paid service with the same interface works with the same settings.

## Which steps to give it {#which-steps}

Each step of a run has its own model, so your server can do all of them or some of them. Your computer's memory and your budget decide between these ways:

- **Everything on your server:** The texts stay on it, and no provider charges for the run. The model needs a context (the text that it can take in one call, with its reply) of about 82,000 tokens for the longest papers. A context of 100,000 tokens is enough to write a briefing on 8 papers, and one on 12 papers can need 130,000.
- **Grading on your server:** Grading has the shortest prompts, about 27,000 tokens with the reply. A smaller model can therefore do it, while a provider's model reads and writes.
- **Reading on your server:** Reading is the largest part of a provider's bill. It needs the longest context, and a model that copies quotes exactly.

[Models for each step](/reference/models#needs) gives the length of every step and what it asks of a model.

## 1. Start the server {#start}

Do steps 1 and 2 of [Start with the app](/start/app) first. Then download a model in the program of your choice, for example with `ollama pull qwen3.8:27b`, and start its server with a long context:

| Program   | Default address             | How to set the context length                                                                         |
| --------- | --------------------------- | ----------------------------------------------------------------------------------------------------- |
| Ollama    | `http://localhost:11434/v1` | The slider in Ollama's own settings, or `OLLAMA_CONTEXT_LENGTH` when you start `ollama serve` (below) |
| LM Studio | `http://localhost:1234/v1`  | **Context Length**, when you load the model                                                           |
| vLLM      | `http://localhost:8000/v1`  | `--max-model-len 100000`                                                                              |

To start Ollama's server from a terminal, quit the Ollama app first, because both use the same port:

::: code-group

```bash [macOS, Linux, WSL]
OLLAMA_CONTEXT_LENGTH=100000 ollama serve
```

```powershell [Windows]
$env:OLLAMA_CONTEXT_LENGTH=100000
ollama serve
```

:::

A longer context needs more memory. Choose a length from the [table of the steps](/reference/models#needs) for the steps that your server does.

Set the length on Ollama in every case. It starts with 4,096 tokens on graphics cards with less than 24 GiB of memory, and with some models it removes the middle of a longer prompt and reports no error. `ollama ps` shows the length in use, and whether the model fits into the graphics card's memory.

## 2. Tell Aparture about it

Add the address, the names of the models as the server knows them, and the context length to `.env.local`:

```bash
APARTURE_LLM_URL=http://localhost:11434/v1
APARTURE_LLM_MODELS=qwen3.8:27b
APARTURE_LLM_CONTEXT=100000
```

Separate several names with commas. If the server asks for a key, add it as `APARTURE_LLM_KEY`.

## 3. Choose the model

[Start the app](/start/app#_4-start-it), write your profile, and choose your categories. Then open <span class="ui-action">Settings</span>. Your models are at the end of every model menu, marked "(your server)". Choose one for each step that should use the server. Without a provider's key, set all five steps.

Click <span class="ui-action">Check the keys and models, free</span>, and try a [first run](/start/app#first-run) with 2 papers. Afterward, set the number of papers to what your context allows, such as 8 for 100,000 tokens.

## 4. Judge the first briefing {#judge}

Compare the first page with a few of its papers before you rely on a new model:

- **Grades:** Open **Everything screened** at the end of the page. The reasons should name what a paper is about, and your core topics should have the highest Fit. The page names papers that got no grade.
- **Notes:** Open **Full notes** in an entry. Aparture removes quotes that are not in the paper, so notes with few quotes are a sign of a weak reading.
- **Writing:** **About this run** at the top names the problems that remained after the checks. If it lists several on most days, use a stronger model for writing.
- **Checking:** A model can miss its own errors. Use a second model for this step if your server has one.

If the page is weak, change the model of one step at a time. A run with fewer full reads also gives the writing model a shorter prompt.

## Limits {#limits}

- **Context:** Aparture does not send a request that exceeds `APARTURE_LLM_CONTEXT`. A paper that is too long is left out and named on the page. Some servers shorten a long prompt without an error, so Aparture also discards a reply when the server reports about a quarter fewer tokens than expected. Set the variable to the server's real length, because Aparture cannot detect a smaller cut.
- **Reply form:** Aparture sends a JSON schema (a description of the fields that the reply must have) with most requests. Ollama, LM Studio, and vLLM can hold a model to it.
- **Time:** A call that takes longer than 20 minutes fails. Aparture sends up to three calls at once while it grades and reads, and a call that waits in the server's queue uses up its 20 minutes.
- **Address:** All text models of the server share one address. [Voices for podcasts](/use/episodes#your-own-speech-service) have their own setting.
- **Cost:** Aparture shows \$0 for these models, also when a paid service charges for them.

The programs' own pages describe these settings: [Ollama](https://docs.ollama.com/context-length), [LM Studio](https://www.lmstudio.ai/docs/developer/openai-compat/structured-output), and [vLLM](https://docs.vllm.ai/en/latest/serving/online_serving/openai_compatible_server.html).
