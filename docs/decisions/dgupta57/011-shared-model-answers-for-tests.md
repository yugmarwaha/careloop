# 011: Tests get Gemini's answers from one package, `tests.model_responses`

- **Date:** 2026-11-29
- **Status:** Accepted
- **Checkpoint:** DT5CP1

## Context

Two test files built a perfect Gemini answer from `data/labels.json`, each with its own copy: `answer_from_labels` in `test_reading.py` and `perfect_answer` in `test_eval_extraction.py`. They had drifted already: one gave the document's type and date, the other did not. DT5CP1 adds recorded answers too, and conflict detection and the summary need the same answers next. Tests had no shared module to put them in, because `backend/tests/` is not a package.

## Decision

`backend/tests/model_responses/` is a package that tests import as `tests.model_responses`. Its `perfect(path, **extra)` is the one perfect answer, built from the labels with only the fields `ExtractedFact` defines, so a new label field does not leak into the answer. mypy gets `explicit_package_bases = true` in `backend/pyproject.toml`, so it names the module `tests.model_responses` as Python does, instead of also finding it as `model_responses`.

## Rejected

- **A `tests/__init__.py`.** It changes how pytest names and imports every test module, to fix one import.
- **Import it as `model_responses` and tell ruff it is first-party.** It works only because pytest puts `tests/` on the path, and the recorder (`012`) runs as a module from `backend/`, so the same code would have two names.
- **A pytest fixture in `conftest.py`.** A fixture cannot be called at import time, as `pytest.mark.parametrize` over every document needs, and `conftest.py` would hold the label format.

## Consequences

Any test can share a helper the same way. A label format change is one edit, in `perfect`.
