# 003: The VM signs in as a service account that can only call Vertex AI

- **Date:** 2026-11-23
- **Status:** Superseded in part by `ymarwaha/039`: the VM no longer calls Vertex AI, so its service account needs no `roles/aiplatform.user`; the model key is in `/srv/app/.env`
- **Checkpoint:** YT6CP1

## Context
The worker on the VM must call Vertex AI, and the course forbids key files and secrets in the repository.

## Decision
Reuse the project `qna-ymarwaha` (billing already on, static IP already reserved). The VM `careloop-server` runs as `careloop-vm`, which has only `roles/aiplatform.user`. The SDK gets short-lived tokens from the VM's metadata server. Setup and rebuild steps are in `docs/deployment.md`.

## Rejected
- **The default Compute Engine service account.** It has Editor on the whole project, so anything running on the VM could change or delete project resources.
- **A key file on the VM.** It can leak and never expires; the metadata server makes it unnecessary.
- **A new project.** It would need billing, APIs and an IP set up again, and the credit is the same.

## Consequences
Code on the VM can call Vertex AI and nothing else. The reserved IP keeps costing about $7 a month if the VM is deleted, so release it with the VM after grading.
