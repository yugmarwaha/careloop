# 039: Call the OpenAI API instead of Gemini on Vertex AI

- **Date:** 2026-12-25
- **Status:** Accepted
- **Checkpoint:** none (after the course)

## Context
The app called Gemini 3.5 Flash-Lite and `gemini-embedding-001` on Vertex AI, signed in with Application Default Credentials (`002`, `003`, `sbhargava24/017`). We want to run it with an OpenAI API key instead. Every model call already goes through `app/model_client.py` (`001`), so the provider is one backend class.

## Decision
- `OpenAIBackend` replaces `VertexBackend`. `MODEL_PROVIDER` is `openai` or `mock`. `OPENAI_API_KEY` comes from `.env` (the VM's `/srv/app/.env`), read as a `SecretStr` so it never shows in a log or repr.
- Generation uses the Responses API with a strict JSON schema built from the Pydantic schema by the SDK's `to_strict_json_schema`, with `default` keys dropped. Every field is then required, so the model answers each one; `ModelClient` validates as before. A refusal, a cut-off answer or an empty one is a `ModelError`.
- A PDF goes as an `input_file`, a PNG or JPG as an `input_image`, both inline as base64, before the prompt, as Gemini got them.
- `MODEL_NAME` defaults to `gpt-6.1-terra`: a current mid-priced model ($1 / $5 per million tokens in December 2026) that reads images and PDFs and supports strict Structured Outputs. Which model to settle on is still open; it is one setting.
- `EMBEDDING_MODEL` defaults to `text-embedding-3-small` with `dimensions=768`, so `EMBEDDING_DIMENSIONS` and the `document_chunks` column stay as they are.
- The SDK's own retries are off (`max_retries=0`); `ModelClient` keeps the one retry policy for every backend. HTTP 401 says to check `OPENAI_API_KEY`.

## Rejected
- **Keep Vertex AI beside OpenAI.** Two real backends to test and document for no current use; the provider stays behind one class, so adding one back is local.
- **`gpt-6-luna`.** Cheapest ($0.10 / $0.50), but OpenAI's image-input table does not list it, and scans need image input. Try it if the evaluation shows it reads well.
- **`gpt-6.3-astra` or `gpt-6.2-sol`.** Stronger but 2 to 8 times the price of `gpt-6.1-terra`, for an extraction task a mid model should handle. Run the evaluation before moving up.
- **`client.responses.parse(text_format=...)`.** It parses for us, but `ModelClient` already validates and the backend contract returns raw text, which the recorder and evaluation keep.
- **Batching embeddings.** The API accepts a list, but one text per request keeps a retry to the text that failed, as before (`sbhargava24/009`).

## Consequences
- Vectors from `gemini-embedding-001` and `text-embedding-3-small` are not comparable: a database with documents read before the switch must read them again (or be recreated with `docker compose down -v`) before evidence search is trusted.
- OpenAI's embeddings have no document/query task type, so `purpose` no longer changes the vector. Search quality may shift; the `search` evaluation cases will show it.
- The recordings in `backend/tests/model_responses/recordings/` and `eval/results.json` / `eval/fairness_results.json` are Gemini's. Re-record and re-run with a key before relying on them for OpenAI.
- `_strict_schema` imports a private SDK module, so `requirements.txt` pins `openai<4`.
- Documents and notes now go to OpenAI's API, not Google's; `docs/threat-model.md` says so.
