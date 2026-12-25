# 030: Show only demo copies whose prepared reading is good enough for the round

- **Date:** 2026-12-03
- **Status:** Accepted
- **Checkpoint:** DT11CP1

## Context

The first `demo.py prepare --count 2` on the VM, on 2026-12-03, read DEMO-01 exactly as labelled: 8 facts on the discharge summary and 9 on the scanned lab report. DEMO-02's lab report, the same image apart from the MRN line, came back Done with 0 facts. Retry re-reads only a Failed document, or one stuck Queued or Reading (`retry_document` in `backend/app/documents.py`), so a Done document with no facts can't be read again. Uploading the same file again would only put a second copy beside it. `prepare` and `next` reported the copy as `done` and would have made it current, and the presenter would have opened an empty lab report in front of the judges.

## Decision

A copy is **ready** when:

- each of its prepared documents (the discharge summary and the lab report) is Done with at least one fact, and
- its discharge summary has an amlodipine fact and a levothyroxine fact. The live C1 needs amlodipine once daily, and the decoy needs levothyroxine in mg. A fact counts when its `normalized_name` or its name as read contains the drug's name.

Any other difference from the labelled counts is fine. The model words and splits things differently from run to run, and the demo doesn't depend on the exact count.

- `prepare` checks every copy it readied. It lists each one as ready or not, with each document's facts read against facts labelled, and why. It makes the first ready copy current and hides the rest. It exits with 1 if any copy is not ready, and says each one cost 2 of the nurse's 50 uploads a day. If no copy is ready, the copy it started from stays assigned, only to keep the pool's place. The output says not to show it, and a larger `--count` moves on from it.
- `next` tries each later copy in order. A copy that is not ready is hidden again, listed as skipped, and never looked at again. `next` stops at the first ready one. If none is left, it hides the ones it tried and leaves the current copy assigned. It then exits with 1, listing each one and the `prepare --count` to run.
- The fix for a copy that is not ready is a spare copy, not a retry.

## Rejected

- **Warn only, and switch rounds as before.** Whoever runs `next` between rounds would have to read the counts and decide under time pressure. The whole point of the pool is that switching takes no judgement.
- **Require the labelled count for every document.** Gemini's facts differ between runs of the same file (the fairness repeat matched for only 2 of 10 pairs), so most good copies would be rejected and the upload limit would run out.
- **Draw the demo's lab report as a text PDF instead of the scan.** It would read reliably, but the demo would no longer show the AI reading a scan, which is one of the reasons SYN-00006 was chosen.
- **Let `demo.py` retry a bad copy by uploading its file again.** The copy would then hold two lab reports, one empty, and the facts screen would show both.
- **Change the worker so a scan with no facts ends Failed.** That would let Retry fix it, but it is the extraction slice's decision, not the demo's. It also affects every upload, including a document that really states nothing.

## Consequences

A bad read costs a spare copy and 2 uploads, not a round. Prepare a few more copies than there are rounds. The check needs the nurse's access, so `next` assigns a candidate copy before checking it and takes both staff off again if it isn't ready. A skipped copy stays in the database, hidden, like a shown one.

The check is only about the prepared documents. The live prescription can still come back wrong during a round. The presenter then shows what the app did with it, or falls back to the video (`YT11CP1`).
