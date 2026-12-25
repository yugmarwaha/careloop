# 002: Draw each document and its labels from the same objects

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** DT4CP1

## Context

The 24 documents feed four kinds of work: the extraction and conflict evaluation cases, the fake model's fixtures, the seed, and the demo. All of them need hand labels that match the documents exactly, down to the quote that the evidence check looks for. Labels written by hand after the PDFs drift whenever a document changes, and a planted conflict is only meaningful if the documents agree everywhere else.

## Decision

`data/generate.py` builds a chart for each patient, which is what the patient's three documents say, from the Synthea extract. A plant function per patient changes the chart and records the conflict or decoy it expects. Each line that states a fact is one object, which draws the line and also writes the fact's label, with the line as its quote. A line too wide for the page is an error and is never wrapped, so a quote never breaks across lines. The PDFs are drawn with reportlab in invariant mode, so the output is the same bytes every run. A test regenerates everything and compares it with the committed files.

The labels use `FactValues` field names, and the tests import the backend to check every label with `check_fact`. They also check that a plain reading of C1, C3 and C4 finds only the planted conflicts.

The labels assume C4 means an active medication with no dose, or a lab value with no unit.

## Rejected

- **Write the labels by hand after making the PDFs.** Quotes and values drift from the documents, and nothing catches it.
- **Make the PDFs with a word processor or HTML-to-PDF tool.** The text layer is harder to control, and line wrapping can split a quote.
- **Let Gemini write the documents.** The ground truth would come from the model under test.
- **Hide the injection in metadata or an image.** Gemini may never read it there. White 2-point text is in the text layer, where the model and the evidence check both read.
- **Keep the labels in a format of our own.** The scorers and fixtures would need a translation step to and from `FactValues`.

## Consequences

Adding a planted case is one function in `PLANTS` followed by `python generate.py`. Changing the fact schema shows up as failing data tests, which is intended. The `data/` tests depend on `backend/app`, so they need pydantic. The quote check uses `pypdf`; if the worker reads PDF text with another library, check that it gives the same lines. When DT4CP5 defines C4, update the labels if the definition differs from the one assumed here.
