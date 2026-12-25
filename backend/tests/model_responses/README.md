# model_responses

Gemini's answers for the synthetic documents in `data/`, for tests to replay through `FakeBackend` (`app/model_client.py`). Import it as `tests.model_responses`.

| File | What it is |
|---|---|
| `__init__.py` | The interface tests use. `perfect(path, **extra)` is the JSON a perfect Gemini would answer for a document, built from its hand labels in `data/labels.json`; `labelled(path)` is the document's labels, and `documents()` lists every labelled path. `contradictions(*pairs)` is the JSON the contradiction check (rule C5) answers, `contradictions()` none, as for every synthetic patient. `recorded(path)` is Gemini's real answer, replayed from its recording; `recording(path)` and `save` read and write a `Recording`, and nothing else knows the file format. |
| `recordings/` | One recording per document, at its path under `documents/` plus `.json`, such as `SYN-00001/lab_report.pdf.json`: the SHA-256 of the file it read, the model, the `PROMPT_VERSION` it answered, the date, and Gemini's answer. Written only by `record.py`. |
| `record.py` | The recorder. It reads each document with `reading.read_document` itself, in a throwaway SQLite database, through a `RecordingBackend` that keeps Gemini's raw text, and saves one recording per document. `read_synthetic(session, path, client)` is that reading on its own, for tests that replay a recording through the same steps. A document that fails is printed, gets no recording, and makes the exit status 1. |

`path` is a document's path as `data/labels.json` gives it, such as `documents/SYN-00001/discharge_summary.pdf`.

## Re-record

From `backend/`, after `gcloud auth application-default login`:

```bash
GOOGLE_CLOUD_PROJECT=qna-ymarwaha .venv/bin/python -m tests.model_responses.record
```

`qna-ymarwaha` is the team's project (`docs/deployment.md`); your account needs `roles/aiplatform.user` there. `--only documents/SYN-00001/lab_report.pdf,...` records just those; try one first to check your account can call Vertex AI. Commit only a full set. Whoever changes `reading.PROMPT_VERSION` re-records every document in the same merge request, and whoever changes a document in `data/documents/` re-records it; a test fails until they do.
