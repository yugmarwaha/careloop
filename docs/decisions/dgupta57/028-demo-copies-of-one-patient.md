# 028: Give each demo round its own copy of SYN-00006, drawn from its chart

- **Date:** 2026-12-03
- **Status:** Accepted
- **Checkpoint:** DT11CP1

## Context

At the expo the presenter gives the same 10-minute demo up to seven times, and each round has to start from the same state. During a round the presenter uploads, approves, resolves and summarizes, and every action writes an audit entry that refers to the patient. Nothing deletes an audit entry (`backend/app/audit.py`), so the patient can't be deleted after a round. The demo patient also has to show the AI doing something hard without a long wait for the model.

## Decision

Each round gets a fresh copy of SYN-00006 under its own MRN, `DEMO-01`, `DEMO-02` and so on. `data/demo.py` draws them.

- SYN-00006 shows the most in one patient. Levothyroxine is written 0.075 mg on one document and 75 mcg on another, and must not be flagged. Amlodipine goes from once to twice daily, a C1. The lab report is a scan.
- `render_copy` takes SYN-00006's chart as `generate.py` builds it, from every record in order, and swaps only the MRN in its record. So the planted changes, which `PLANTS` looks up by MRN, and the document dates, which come from the record's place in the list, stay as in the original. The only line that differs is "MRN:".
- `render` takes `scan_as`, so a copy keeps SYN-00006's entry in `SCANNED` and its scan noise. Every copy's lab report is then the same grey, tilted JPEG that was tested, apart from the MRN line.
- The copies are drawn into `data/demo/`, which git ignores.

## Rejected

- **Delete the round's patient, or its rows, with SQL.** The audit log refers to the patient and is never deleted. Deleting the rows around it would leave entries that point at nothing, and it needs a database shell on the VM between rounds.
- **Reset SYN-00006 in place: delete its reviews and summaries, reopen its conflicts.** Each of those actions has an audit entry, so the log would describe reviews that no longer exist. It also needs SQL between rounds, where a mistake costs the next round.
- **Upload SYN-00006's committed files under a new MRN.** The documents print "MRN: SYN-00006", so the documents and the patient heading would disagree on screen.
- **Build the copy's chart from a record whose MRN is changed first.** `PLANTS` would find no plant for `DEMO-01`, so the copy would lose the 75 mcg and the twice-daily amlodipine, and its document dates would move. A test fails if this comes back.
- **Seed the scan noise with the copy's MRN.** Each copy's scan would then look different from the one that was tested.
- **Commit the rendered copies.** They are the same bytes from the same extract every time, and seven sets of three files would add a few MB that nothing reads.

## Consequences

Every round starts from a patient no one has touched, and nothing is ever deleted. The used copies stay in the database, with their audit entries. The lab report's scan noise is the same on every copy, so how well the model reads it should not vary from round to round any more than the model itself does.

A copy's fact ids in its labels start with its own MRN. A test checks that, with the MRN put back, each copy's labels equal SYN-00006's in `labels.json`. A change to SYN-00006's plant changes the demo too, so check the demo again after one.
