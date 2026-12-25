# 020: Keep each single-fact conflict unique with a partial index, not `NULLS NOT DISTINCT`

- **Date:** 2026-11-30
- **Status:** Accepted
- **Checkpoint:** DT4CP5
- **Supersedes:** the unique key in `013`. The rest of `013` stands: pairs are stored smaller id first, and both facts must be the conflict's patient's.

## Context

`013` made `(rule, fact_a_id, fact_b_id)` unique with `NULLS NOT DISTINCT`, so a C4, whose `fact_b_id` is null, could not be stored twice. The backend tests run on SQLite, which has no `NULLS NOT DISTINCT` and treats every null as distinct. There, a second copy of a C4 would be accepted, and the tests that `detect_conflicts` can run again would pass even if it stored one twice.

## Decision

Two keys. A plain `UNIQUE (rule, fact_a_id, fact_b_id)` covers pairs. A partial unique index, `uq_conflicts_single_fact` on `(rule, fact_a_id) WHERE fact_b_id IS NULL`, covers single-fact conflicts, declared with both `postgresql_where` and `sqlite_where`, so both databases enforce it.

## Rejected

- **Keep `NULLS NOT DISTINCT`.** PostgreSQL would be right and SQLite silently wrong, so no unit test could catch a duplicate C4.
- **Run the conflict tests on PostgreSQL only.** Every other backend test runs on SQLite in memory with no server, and one table is not worth a second database in CI.
- **Store a sentinel such as 0 in `fact_b_id` for C4.** A foreign key cannot point at a fact 0, so the patient check on `fact_b_id` would be lost, and every reader would have to know that 0 means none.

## Consequences

Both databases refuse the same duplicates, which `tests/test_conflicts.py` checks. Detection's insert names the key it skips on: the pair constraint for C1 to C3 and C5, and the partial index for C4. PostgreSQL 15 is no longer needed for this table.
