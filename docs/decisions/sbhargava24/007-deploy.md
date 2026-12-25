# 007: Deploy main with its own WIF pool, one Compose file, and rights on one VM

- **Date:** 2026-11-27
- **Status:** Accepted
- **Checkpoint:** ST6CP1, ST6CP2

## Context
A merge to `main` must reach the VM `careloop-server` in `qna-ymarwaha` with no secret stored in GitLab (requirements.md, T6). The project already holds P3's deploy setup (pool `gitlab`, account `gitlab-deployer`), bound to P3's repository and its `production` branch. The VM serves plain HTTP.

## Decision
- A new Workload Identity pool, `careloop-gitlab`, whose provider accepts GitLab ID tokens only when `project_path` is this repository, `ref` is `main` and the branch is protected. It maps to a new service account, `careloop-deployer`.
- `careloop-deployer` gets admin login on `careloop-server` only, the IAP tunnel on the project, read-only Compute access for `gcloud compute ssh`, and permission to act as `careloop-vm`, which OS Login needs on a VM with its own service account. SSH is open only to Google's IAP range.
- `docker-compose.yml` is the one Compose file. Each built service has both `build:` and `image:`; CI builds and pushes the images tagged with the commit, and the VM pulls them and starts with `--no-build`.
- The steps on the VM are in `deploy-on-vm.sh`, under version control, not inline in the CI YAML. The registry password reaches it on standard input.
- `build-images` and `deploy` have no `needs:`, so they wait for every lint, test, smoke-test and secret-detection job. The deploy passes only if the public `/api/health` answers.
- On the VM, `WEB_PORT=80` and `SESSION_COOKIE_SECURE=false`, set by the script.

## Rejected
- **Reusing P3's pool and `gitlab-deployer`.** Pointing its condition at this repository would break P3's deploy, and both projects would share one identity.
- **Project-wide `compute.osAdminLogin`, as in the P3 guide.** It is root on every VM in the project; a compromised pipeline should reach only CareLoop's VM.
- **The IAP tunnel on `careloop-server` only.** The first script used `gcloud iap tcp iam`, which does not exist, so Yug's run failed there. Setting it per VM would need the IAP REST API in the script. A tunnel only reaches port 22, and signing in still needs `compute.osAdminLogin`, which stays on this VM alone, so the project-wide tunnel adds little.
- **A `production` branch.** The schedule deploys `main`, which is protected and only changes through reviewed merge requests.
- **A separate `docker-compose.prod.yml`.** The dev file already has no source mounts or reload, so a second file would only drift from it.
- **Building on the VM.** An e2-medium would build the frontend slowly at every deploy, and the VM would need the source.
- **A service account key in a CI variable.** A stored secret that never expires; the course forbids it.

## Consequences
Setting up needs a project owner once (the script in `docs/deployment.md`). The session cookie travels unencrypted until the VM has HTTPS (threat A10). If pulling the new images fails, the script stops before restarting anything, so the previous version keeps running.
