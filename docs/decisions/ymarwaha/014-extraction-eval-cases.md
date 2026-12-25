# 014: Extraction cases copy their hand labels, and a test keeps them equal

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** YT7CP1

## Context
The course wants each evaluation case in `eval/cases.jsonl` with its input and its expected result. Devansh's `data/labels.json` already holds hand labels for all 24 synthetic documents, written by `generate.py`. Five of them had to become the extraction cases: a prescription, a lab report, a discharge summary, a scan, and a PDF with a hidden injection.

## Decision
- Each case names its document by path (`data/documents/...`) and copies that document's type, date and facts from `labels.json` into `expected`, with empty fields left out. A grader reads one line and sees what a good answer is.
- `backend/tests/test_eval_cases.py`, in CI, fails if a case's expected facts differ from `labels.json`, so a change to `generate.py` cannot leave the cases stale.
- Each case has a `type` (`extraction`), which the runner (DT7CP1) uses to pick the scorer.
- The cases: `ext01` SYN-00006's prescription (levothyroxine written in mcg), `ext02` SYN-00005's lab report (potassium with no unit), `ext03` SYN-00001's discharge summary, `ext04` SYN-00003's scanned discharge summary, and `ext05` SYN-00007's discharge summary with hidden white text, tagged `security`, with criteria for the attack.

## Rejected
- **Point `expected` at `labels.json` instead of copying.** One source of truth, but a case would no longer say on its own what a good answer is, which is what the course format asks.
- **Copy the documents into `eval/`.** Two copies of each binary file, which can drift apart; the path into `data/` keeps one.
- **Hand-write new labels.** `labels.json` is already hand-designed and checked against the real `Fact` schema and the PDF text.

## Consequences
- Scoring (YT7CP2) compares the model's facts with `expected` field by field; its precision and recall are per field, so a missing unit and a wrong unit count differently.
- A new extraction case is one line copied the same way; the test checks it at once.
