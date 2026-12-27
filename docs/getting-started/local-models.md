# Your own model server

Aparture can send its requests to a model that runs on your own computer or on a server you manage. It works with programs that offer an OpenAI-compatible server, such as [Ollama](https://ollama.com), [LM Studio](https://lmstudio.ai), and [vLLM](https://docs.vllm.ai).

The server must meet two conditions:

- **Chat Completions with a JSON schema:** Aparture calls `/chat/completions` with `response_format: {type: "json_schema"}`, because almost every step reads structured replies. The documentation or source code of all three programs above describes this support.
- **Enough context:** The briefing on 12 papers needs about 56,000 tokens for its prompt and up to 20,000 for the reply. The notes on one paper take its whole text, which is up to 75,000 tokens for a very long one. Grading takes about 20,000 tokens. These are Aparture's planning figures, and models that reason first need more.

A smaller model can grade the abstracts on your server while a hosted model reads the papers and writes the briefing. Each step is set separately.

## 1. Start the server

Start the program with a model and a context length that fits your use:

| Program   | Default address             | Context length                                                                   |
| --------- | --------------------------- | -------------------------------------------------------------------------------- |
| Ollama    | `http://localhost:11434/v1` | `OLLAMA_CONTEXT_LENGTH=100000 ollama serve`, or the slider in the app's settings |
| LM Studio | `http://localhost:1234/v1`  | **Context Length** when you load the model                                       |
| vLLM      | `http://localhost:8000/v1`  | `--max-model-len 100000`                                                         |

::: warning Set the context length on Ollama
Ollama starts with 4,096 tokens on graphics cards with less than 24 GiB of memory. With some models it removes the middle of a longer prompt and reports no error.
:::

## 2. Add to `.env.local`

Set the address and the names of the models, as the server knows them, with commas between names:

```bash
APARTURE_LLM_URL=http://localhost:11434/v1
APARTURE_LLM_MODELS=qwen3.8:27b
APARTURE_LLM_CONTEXT=100000
```

Restart `npm run dev`. The models then appear at the end of every model menu in Settings and on the Podcast card, marked "(your server)".

| Variable               | Meaning                                                      | Default |
| ---------------------- | ------------------------------------------------------------ | ------- |
| `APARTURE_LLM_URL`     | The server's address, up to and including `/v1`              | Unset   |
| `APARTURE_LLM_MODELS`  | The models to offer in Settings                              | Unset   |
| `APARTURE_LLM_CONTEXT` | The context length the server runs with, in tokens. Required | Unset   |
| `APARTURE_LLM_KEY`     | The server's key, if it asks for one                         | Unset   |

Aparture uses one address for text models at a time. Podcast voices have [their own](/add-ons/podcast#your-own-speech-service). A vLLM server holds one model, so two vLLM models need a router in front of them.

## 3. Verify

::: warning Not yet tried with these programs
This connection has been tested against stand-in servers. It has not been run with Ollama, LM Studio, or vLLM.
:::

1. Choose the model for at least one step in Settings. A model on your own server is used only for the steps that you set to it. Without a provider key, set all five.
2. Click **Check the keys and models, free**, which asks the server for its list of models ([Verify your setup](/getting-started/verify-setup)).
3. Try a [small run](/getting-started/verify-setup#small-run).

## How Aparture guards the context length

Aparture estimates the size of each request and leaves room for the reply. It does not send a request that exceeds `APARTURE_LLM_CONTEXT`, and the error names both numbers.

Aparture also compares its estimate with the number of tokens the server says it read. It discards the reply when more than about a quarter of the prompt appears to be missing, or when the prompt and the reply together filled the context. A smaller cut can pass this check. Keep the setting equal to the server's real context length.

## Speed and cost

A call that takes longer than 20 minutes fails, and calls that wait in the server's queue count toward that time. An address where nothing answers stops the run at the first call. Aparture sends up to three calls at once when it grades and when it reads.

Aparture shows $0 for these models. If `APARTURE_LLM_URL` points to a paid service, its charges do not appear in Aparture.

## Hosted services

The same settings work for a hosted service that meets the first condition above.

## Next

Proceed to [Verify your setup](/getting-started/verify-setup).

---

_Program defaults read 2026-12-25 from [docs.ollama.com/context-length](https://docs.ollama.com/context-length), [lmstudio.ai/docs](https://www.lmstudio.ai/docs/developer/openai-compat/structured-output), and [docs.vllm.ai](https://docs.vllm.ai/en/latest/serving/online_serving/openai_compatible_server.html)._
