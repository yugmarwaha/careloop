# CareLoop to-do

## Reliability

- [ ] Recover missing document jobs automatically using PostgreSQL.

  **Example.** The API saves document 101 as `Queued` in PostgreSQL, then crashes before sending the job to Redis. Redis persistence cannot restore a job it never received.

  **Today.** Staff can [retry a stuck document](docs/specs/documents.md) after 10 minutes.

  **Recommendation.** Keep Redis persistence. Before relying on unattended processing, add a periodic check for stale `Queued` documents. Requeue only missing jobs, skip active work, and limit retries.

  **Test.** Simulate the crash with a synthetic document. Run recovery twice and verify that the worker processes it once without manual intervention.
