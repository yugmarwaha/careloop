# 013: Store a conflict as an ordered pair of facts, unique with `NULLS NOT DISTINCT`

- **Date:** 2026-11-29
- **Status:** Superseded in part by `020` (the unique key for C4)
- **Checkpoint:** DT3CP1

## Context

Rules C1 to C3 find a pair of facts that disagree, C4 finds one fact that is missing something, and Yug's C5 (`YT4CP9`) will find pairs the model flags. The rules run again after every reading and every review (`017`), so the table itself has to make a second copy of the same conflict impossible, including when two runs for one patient overlap.

## Decision

`conflicts` has `fact_a_id` and a nullable `fact_b_id`. A pair is stored with the smaller id first, enforced by a check (`fact_a_id < fact_b_id`), so one pair has one spelling. The key `(rule, fact_a_id, fact_b_id)` is unique with `NULLS NOT DISTINCT` (PostgreSQL 15 and later), so a C4, whose `fact_b_id` is null, is unique too. Both fact columns reference `(facts.id, facts.patient_id)` together with the conflict's `patient_id`, the way `facts` references its document, so a conflict cannot join two patients' facts. A conflict is deleted with its facts.

## Rejected

- **A `fact_ids` JSONB list.** No foreign key and no unique index can see inside it, so the duplicate check and the patient check would live only in code.
- **Unordered pairs, with code that checks for an existing row first.** Two runs at the same moment could both find nothing and both insert. The order is one rule the database enforces.
- **A plain `UNIQUE`.** PostgreSQL treats nulls as distinct by default, so every rerun would add another copy of each C4.
- **A separate table for C4.** The conflicts screen and its review would then read and act on two lists for one idea.

## Consequences

Detection can insert with `ON CONFLICT DO NOTHING` and stay correct when runs overlap. A conflict links at most two facts, so a contradiction among three facts is stored as its pairs. Rules that pick the pair's order must sort the ids, and anything that shows "the stopped one" for C3 must read it from the facts, not from the column order.
