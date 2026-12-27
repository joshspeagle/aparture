# Your own model server

Aparture can use a model that runs on your computer, or on a server that you manage, for any step of a run. It works with programs that offer an OpenAI-compatible server, such as [Ollama](https://ollama.com), [LM Studio](https://lmstudio.ai), and [vLLM](https://docs.vllm.ai).

::: warning Not yet tried with these programs
This connection has been tested against stand-in servers. It has not been run with Ollama, LM Studio, or vLLM.
:::

The server needs the following:

- **Replies in a fixed form:** Aparture calls `/chat/completions` with a JSON schema (a description of the fields that the reply must have). Ollama, LM Studio, and vLLM all offer this feature.
- **Enough context:** The context length is the number of tokens (pieces of words) that a model can take in one call, with its reply. Writing a briefing on 12 papers needs about 76,000 tokens, the notes on a very long paper about 82,000, and grading about 27,000. A model that reasons first needs more.

A small model can grade on your server while a provider's model reads and writes, because each step has its own setting.

## 1. Start the server

| Program   | Default address             | How to set the context length                                                       |
| --------- | --------------------------- | ----------------------------------------------------------------------------------- |
| Ollama    | `http://localhost:11434/v1` | `OLLAMA_CONTEXT_LENGTH=100000 ollama serve`, or the slider in Ollama's own settings |
| LM Studio | `http://localhost:1234/v1`  | **Context Length**, when you load the model                                         |
| vLLM      | `http://localhost:8000/v1`  | `--max-model-len 100000`                                                            |

Set the length on Ollama in every case. It starts with 4,096 tokens on graphics cards with less than 24 GiB of memory. With some models it removes the middle of a longer prompt and reports no error.

## 2. Tell Aparture about it

Add the address, the names of the models as the server knows them, and the context length to `.env.local`:

```bash
APARTURE_LLM_URL=http://localhost:11434/v1
APARTURE_LLM_MODELS=qwen3.8:27b
APARTURE_LLM_CONTEXT=100000
```

Separate several names with commas. If the server asks for a key, add it as `APARTURE_LLM_KEY`.

## 3. Choose the model

Open <span class="ui-action">Settings</span>. Your models are at the end of every model menu, marked "(your server)". Choose one for each step that should use the server. Without a provider key, set all five steps.

Then click <span class="ui-action">Check the keys and models, free</span>, and try a [first run](/start/app#first-run) with 2 papers.

## Limits

- **Context:** Aparture estimates the length of each request and does not send one that exceeds `APARTURE_LLM_CONTEXT`. It also compares the estimate with the number of tokens that the server reports. It discards the reply when more than about a quarter of the prompt appears to be missing. A smaller cut can pass this check, so keep the setting equal to the server's real context length.
- **Time:** A call that takes longer than 20 minutes fails. Aparture sends up to three calls at once while it grades and reads, and a call that waits in the server's queue uses up its 20 minutes.
- **Address:** All text models of the server share one address. [Voices for podcasts](/details/episodes#your-own-speech-service) have their own setting.
- **Cost:** Aparture shows \$0 for these models. A paid service that meets these conditions works with the same settings, and its charges do not appear in Aparture.

_Program defaults read on 2026-12-25 from [docs.ollama.com](https://docs.ollama.com/context-length), [lmstudio.ai](https://www.lmstudio.ai/docs/developer/openai-compat/structured-output), and [docs.vllm.ai](https://docs.vllm.ai/en/latest/serving/online_serving/openai_compatible_server.html)._
