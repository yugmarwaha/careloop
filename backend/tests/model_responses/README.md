# model_responses

The model's answers for the synthetic documents in `data/`, for tests to replay through `FakeBackend` (`app/model_client.py`). Import it as `tests.model_responses`.

| File | What it is |
|---|---|
| `__init__.py` | The interface tests use. `perfect(path, **extra)` is the JSON a perfect model would answer for a document, built from its hand labels in `data/labels.json`; `labelled(path)` is the document's labels, and `documents()` lists every labelled path. `contradictions(*pairs)` is the JSON the contradiction check (rule C5) answers, `contradictions()` none, as for every synthetic patient. `recorded(path)` is the real model's answer, replayed from its recording; `recording(path)` and `save` read and write a `Recording`, and nothing else knows the file format. |
| `recordings/` | One recording per document, at its path under `documents/` plus `.json`, such as `SYN-00001/lab_report.pdf.json`: the SHA-256 of the file it read, the model, the `PROMPT_VERSION` it answered, the date, and the model's answer. Written only by `record.py`. The committed set was recorded with `gemini-3.5-flash-lite` before the switch to OpenAI (decision `ymarwaha/039`) and has not been re-recorded with OpenAI yet. |
| `record.py` | The recorder. It reads each document with `reading.read_document` itself, in a throwaway SQLite database, through a `RecordingBackend` that keeps the model's raw text, and saves one recording per document. `read_synthetic(session, path, client)` is that reading on its own, for tests that replay a recording through the same steps. A document that fails is printed, gets no recording, and makes the exit status 1. |

`path` is a document's path as `data/labels.json` gives it, such as `documents/SYN-00001/discharge_summary.pdf`.

## Re-record

From `backend/`, with `OPENAI_API_KEY` in the repository's `.env` (see `.env.example`):

```bash
.venv/bin/python -m tests.model_responses.record
```

It records with `MODEL_NAME`. `--only documents/SYN-00001/lab_report.pdf,...` records just those; try one first to check your key works. Commit only a full set. Whoever changes `reading.PROMPT_VERSION` re-records every document in the same merge request, and whoever changes a document in `data/documents/` re-records it; a test fails until they do.
