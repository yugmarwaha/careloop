# 002: Use Gemini 3.5 Flash-Lite

- **Date:** 2026-11-22
- **Status:** Superseded by `ymarwaha/039` (the OpenAI API)
- **Checkpoint:** YT4CP1

## Context
The proposal named Gemini 2.5 Flash. A live call on Vertex AI returned HTTP 404 for `gemini-2.5-flash` in every region we tried: the model is retired.

## Decision
`MODEL_NAME=gemini-3.5-flash-lite`, region `global`. It answered a real extraction call correctly in about a second.

## Rejected
- **Keep Gemini 2.5 Flash.** Vertex AI no longer serves it.
- **Gemini 3.5 Flash.** Stronger on long or messy PDFs, but costs more; Flash-Lite is what the course tool uses and fits our credit.
- **A specific region such as `us-central1`.** The models we tried were not found there; `global` routes to a region with capacity.

## Consequences
The model name lives only in `config.py` and `.env`, so trying another model is a one-line change. If extraction quality is too low in the evaluation, test `gemini-3.5-flash` first.
