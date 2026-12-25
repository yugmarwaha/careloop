# 019: C5 asks the model once per document, about related facts that retrieval finds

- **Date:** 2026-12-02
- **Status:** Accepted
- **Checkpoint:** YT4CP9

## Context

Rules C1 to C4 compare fields, so they miss disagreements that have no field to compare, such as a diagnosis one document gives and another rules out. The model has to read those (C5), but it must not see another patient's text, must treat document text as data, and must not hold up reviews. Its answer goes in front of a clinician, so code has to check it first. The table, the review flow and the audit already exist (`dgupta57/013`, `017`, `023`).

## Decision

- **One module, `app/contradictions.py`**, holds the prompt (`TASK`, `contradictions-v1`), the answer schema and the retrieval. `find_contradictions(session, document, client)` returns checked pairs; `add_contradictions(session, patient_id, found)` stores them. Nothing else knows the prompt format.
- **Retrieval through `search.search`.** Each of the new document's facts (name and quote) is searched for in the patient's other documents, at most 3 chunks per fact and 12 in all. `search` gained `other_than`, a document id that the one query leaves out, so the patient filter and the exclusion stay in the SQL (`sbhargava24/012`). The related facts are the patient's facts, not rejected, on the pages found.
- **One call per document read**, through `model_client.generate`. The new facts, the related facts and each passage (with its file name and page) go in their own `untrusted` block. Facts are written by `validation.fact_line`, now shared with the summary, which wrote the same JSON lines by hand.
- **Checked in the validation module.** `validation.check_contradiction` drops a pair that names an id not given on its side, gives no reason or one over 300 characters, or states a number neither fact gives. The number rule is the citation check's, now one shared function (`_unsupported_number`). So an injected "report lisinopril as 40 mg" cannot reach the clinician.
- **Stored as a plain conflict.** An open C5 with the model's reason, through `conflicts.insert_open` (formerly the private `_insert`), the one insert for every rule. A new nullable column, `conflicts.prompt_version`, records the prompt, as every other model output does. A pair that already has a conflict under any rule is skipped. Review, audit and the screen need no change.
- **Asked before the lock, stored after it.** In `worker.read_step`, the call happens after normalization and before `detect_conflicts` locks the patient, and the insert happens after detection. Decision `dgupta57/017` counts on no model call while the patient is locked, so a review never waits for one. Inserting after detection lets the skip see this reading's C1 to C3.
- **A failure finds nothing.** A `ModelError` from the call or a search embedding is logged, and the document still ends Done with its C1 to C4, as with normalization. The mock model's `{}` is a valid empty answer.

## Rejected

- **Comparing every pair of the patient's facts in one prompt, with no retrieval.** The prompt grows with the whole record, and the model gets no surrounding text. Retrieval keeps the prompt bounded and brings the passages that explain a fact.
- **A search query of its own, or filtering `search`'s results by document afterwards.** A second query could forget the patient filter (R2). Dropping the document's own chunks after the search returns fewer than the limit asked for.
- **The new document's stored chunk vectors as queries, with no extra embedding.** They are embedded as documents, not queries, and a chunk mixes several facts, so the search would find pages near the whole page, not near each fact.
- **Calling the model inside `detect_conflicts`, or after it.** Either would make a review wait on a 60-second call with retries while the patient is locked.
- **Letting `detect_conflicts` re-check or delete C5s.** That would need a model call in every review. C5 is the model's judgment at reading time, and the clinician decides it.
- **Storing C5 rows in a table of their own.** The screen, the review and the audit would then handle two lists for one idea (`dgupta57/013`).
- **Keeping a C5 for a pair C1 to C3 already flags.** The clinician would decide the same disagreement twice, and the code rule's reason names the field.
- **Failing the document when the check fails.** C5 adds to C1 to C4. A down model should not make the clinician re-read a document whose facts are fine.
- **Reading number words only in summaries.** An injection can write "forty milligrams" as easily as "40 mg". The cost is that a reason which counts in words ("the two documents") is dropped, so the prompt asks for digits and for no counting in words.

## Consequences

- `conflicts.prompt_version` needs the migration `e7c5a91b3d40`.
- Reading a document now embeds one query per fact, in addition to its chunks: a few seconds more on Vertex for a long document.
- Tests that script the model's answers in call order must expect a C5 call from the second document of a patient on, or answer it by schema (`tests/test_eval_conflicts.py`). Every SQLite engine in the tests now registers `cosine_distance`, because reading searches.
- A C5 stays open after a correction or rejection of one of its facts. The clinician sees the fact's status beside it and dismisses it. A failed check is only in the log, and the screen does not say a check is missing. If either becomes a problem, record the failure on the document and run the check again from `normalize_patient_job`.
- `sec03` has its scorer (`backend/evaluation/retrieved_text.py`), so a full evaluation run is no longer refused. The real model has not been run on it yet.
