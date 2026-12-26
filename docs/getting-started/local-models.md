# Your own model server

Aparture can send its requests to a model that runs on your own computer or on a server you manage. It works with programs that offer an OpenAI-compatible server, such as [Ollama](https://ollama.com), [LM Studio](https://lmstudio.ai), and [vLLM](https://docs.vllm.ai).

The server must meet two conditions:

- **Chat Completions with a JSON schema:** Aparture calls `/chat/completions` with `response_format: {type: "json_schema"}`, because almost every stage reads structured replies. The documentation or source code of all three programs above describes this support.
- **Enough context:** With its reply, one paper takes about 32,000 tokens, a 20-paper briefing about 60,000, and a podcast script for 20 papers about 55,000. These are Aparture's planning figures. Long papers and models that reason first need more. The filter, scoring, and quick summaries need a few thousand.

A smaller model can run the filter, the scoring, and the quick summaries on your server while a hosted model reads the papers and writes the briefing. Each slot is set separately.

## 1. Start the server

Start the program with a model and a context length that fits your use:

| Program   | Default address             | Context length                                                                  |
| --------- | --------------------------- | ------------------------------------------------------------------------------- |
| Ollama    | `http://localhost:11434/v1` | `OLLAMA_CONTEXT_LENGTH=64000 ollama serve`, or the slider in the app's settings |
| LM Studio | `http://localhost:1234/v1`  | **Context Length** when you load the model                                      |
| vLLM      | `http://localhost:8000/v1`  | `--max-model-len 64000`                                                         |

::: warning Set the context length on Ollama
Ollama starts with 4,096 tokens on graphics cards with less than 24 GiB of memory. With some models it removes the middle of a longer prompt and reports no error.
:::

## 2. Add to `.env.local`

Set the address and the names of the models, as the server knows them, with commas between names:

```bash
APARTURE_LLM_URL=http://localhost:11434/v1
APARTURE_LLM_MODELS=qwen3.8:27b
APARTURE_LLM_CONTEXT=64000
```

Restart `npm run dev`. The models then appear at the end of every model menu in Settings and on the Podcast card, marked "(your server)".

| Variable               | Meaning                                                      | Default |
| ---------------------- | ------------------------------------------------------------ | ------- |
| `APARTURE_LLM_URL`     | The server's address, up to and including `/v1`              | Unset   |
| `APARTURE_LLM_MODELS`  | The models to offer in Settings                              | Unset   |
| `APARTURE_LLM_CONTEXT` | The context length the server runs with, in tokens. Required | Unset   |
| `APARTURE_LLM_IMAGES`  | Page images to send with a paper                             | `0`     |
| `APARTURE_LLM_KEY`     | The server's key, if it asks for one                         | Unset   |

Aparture uses one address for text models at a time. Podcast voices have [their own](/add-ons/podcast#your-own-speech-service). A vLLM server holds one model, so two vLLM models need a router in front of them.

## 3. Verify

::: warning Not yet tried with these programs
This connection has been tested against stand-in servers. It has not been run with Ollama, LM Studio, or vLLM.
:::

1. Assign the model to at least one slot in Settings.
2. Run the [API Setup Check](/getting-started/verify-setup#step-0-api-setup-check-free), which asks the server for its list of models.
3. Run the [Minimal API Test](/getting-started/verify-setup) to exercise real requests.

## How Aparture guards the context length

Aparture estimates the size of each request and leaves room for the reply. It does not send a request that exceeds `APARTURE_LLM_CONTEXT`, and the error names both numbers.

Aparture also compares its estimate with the number of tokens the server says it read. It discards the reply when more than about a quarter of the prompt appears to be missing, or when the prompt and the reply together filled the context. A smaller cut can pass this check, and page images hide part of a cut. Keep the setting equal to the server's real context length.

## How a local model reads a paper

Aparture converts the PDF on your computer and sends the text of every page. The briefing marks these papers _text only_, and a scanned PDF without readable text is refused. Figures are left out by default, because many local models read only text and Aparture counts 1,500 tokens for each page image. For a model that accepts images, set `APARTURE_LLM_IMAGES` to the number of pages to send as images.

## Speed and cost

A call that takes longer than 20 minutes fails, and calls that wait in the server's queue count toward that time. An address where nothing answers stops the stage at the first call. If calls time out, lower the parallel-call settings for each stage under **Settings → Advanced Options**.

Aparture shows $0 for these models. If `APARTURE_LLM_URL` points to a paid service, its charges do not appear in Aparture.

## Hosted services

The same settings work for a hosted service that meets the first condition above.

## Next

Proceed to [Verify your setup](/getting-started/verify-setup).

---

_Program defaults read 2026-12-25 from [docs.ollama.com/context-length](https://docs.ollama.com/context-length), [lmstudio.ai/docs](https://www.lmstudio.ai/docs/developer/openai-compat/structured-output), and [docs.vllm.ai](https://docs.vllm.ai/en/latest/serving/online_serving/openai_compatible_server.html)._
