# 001: One module calls Gemini, and only temporary failures are retried

- **Date:** 2026-11-22
- **Status:** Accepted; the provider (Vertex AI) is superseded by `ymarwaha/039`, the rest stands
- **Checkpoint:** YT4CP1

## Context
The API and the worker both call Gemini. The course requires that a model failure never crashes the app (requirements.md, T4), and CI must run without Google credentials.

## Decision
`backend/app/model_client.py` is the only code that talks to Gemini. `generate(prompt, schema, files)` returns a Pydantic object or raises `ModelError`. It has a 60-second timeout and retries timeouts, connection failures and HTTP 408, 429, 500, 502, 503 and 504 up to three times, after 1, 2 and 4 seconds; when retries run out it raises `ModelUnavailableError`. `MODEL_PROVIDER=mock` swaps in a fake backend that goes through the same retry and validation code.

## Rejected
- **Calling the SDK directly from each feature.** The timeout, retries and credentials would be copied into every caller, and changing provider would touch many files.
- **The SDK's own retry option.** It would hide which errors were retried, and the fake backend could not exercise it.
- **Retrying a wrong-shaped answer.** Gemini is already given the schema, so a second try rarely fixes it and only doubles the wait.
- **A fake that bypasses `ModelClient`.** Tests would then skip the real retry and validation code.

## Consequences
A provider change is one file. `str(ModelError)` is technical (it can hold HTTP codes), so the worker shows the user its own plain sentence (`006`).
