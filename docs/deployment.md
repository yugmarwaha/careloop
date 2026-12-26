# Deployment

CareLoop runs on one Compute Engine VM in Google Cloud. This page lists what exists, and the commands that rebuild it.

## What exists

| Thing | Value |
|---|---|
| Project | `qna-ymarwaha`, billed to Yug's Google Cloud education credit. Reused from P3. |
| VM | `careloop-server`, `e2-medium` (2 vCPU, 4 GB), zone `us-central1-a`, Ubuntu 24.04, 30 GB disk, no snapshot schedule. |
| Public IP | `136.119.111.84`, the static address `permanent-grading-ip`. |
| Firewall | The default `http-server` and `https-server` rules, through the VM's tags. |
| VM identity | Service account `careloop-vm@qna-ymarwaha.iam.gserviceaccount.com`, scope `cloud-platform`. It needs no role: the model is called with an API key, not as this account (see below). |
| Sign-in | OS Login: `gcloud compute ssh careloop-server --zone us-central1-a --project qna-ymarwaha`. |
| Software | Docker Engine with the Compose plugin. Your user is in the `docker` group. |
| App folder | `/srv/app`. Its `.env` exists only on the VM, readable by its owner only. |
| Deploy identity | Service account `careloop-deployer@qna-ymarwaha.iam.gserviceaccount.com`, reached only through the Workload Identity pool `careloop-gitlab`, provider `gitlab`. It may log in to `careloop-server` as admin, open an IAP tunnel to the project's VMs (a tunnel alone signs in nowhere), and read (not change) the project's Compute Engine settings, which `gcloud compute ssh` needs. Nothing else. P3's `gitlab` pool and `gitlab-deployer` are separate and unused here. |
| SSH | Only through IAP: the firewall rule `allow-ssh-from-iap` opens port 22 to Google's range `35.235.240.0/20`. |
| Images | This project's GitLab container registry: `backend` (the API and the worker) and `web`, tagged with the commit. |

## How a merge to main reaches the VM

`.gitlab-ci.yml` holds two jobs that run only on `main`, after every lint, test, smoke-test and secret-detection job has passed:

1. `build-images` builds the `backend` and `web` images with `sh ci/build-images.sh` and pushes them to the registry, tagged with the commit.
2. `deploy` gets an ID token from GitLab. Google accepts it only if it comes from this repository's protected `main` branch (the provider's attribute condition), and exchanges it for a short-lived token as `careloop-deployer`. The job copies both Compose files, `Caddyfile` and `deploy-on-vm.sh` to the VM through IAP and runs the script, which pulls the new images, restarts the stack in `/srv/app`, and runs the seed if the VM's `.env` sets `SEED_PASSWORD`. The job passes only when `https://$SITE_HOST/api/health` answers.

No secret is stored in GitLab. The VM pulls images with the job's own `CI_REGISTRY_PASSWORD`, sent on standard input, which stops working when the job ends.

## HTTPS rollout

Point a public DNS name at the VM, allow inbound TCP 80 and 443 and set the protected GitLab variable `SITE_HOST` to that hostname alone. Use Docker Engine 25+ and Docker Compose 2.24.4+ for startup probes and the HTTPS overlay. The deployment needs a hostname before it can proceed. Check DNS and certificate issuance before sharing the new URL.

The HTTPS overlay removes nginx's published port and forces Secure session cookies. [Caddy](https://caddyserver.com/docs/automatic-https) redirects HTTP, obtains and renews certificates, and stores keys in the private `certificates` volume. Preserve this volume. For manual Compose operations in `/srv/app`, export `SITE_HOST`, `CI_REGISTRY_IMAGE`, `IMAGE_TAG` and `COMPOSE_FILE=docker-compose.yml:docker-compose.https.yml` as in the deploy script. Running the base file alone exposes HTTP.

Verify a 308 with `curl -I "http://$SITE_HOST/"` and a 200 with HSTS and no-store using `curl -i "https://$SITE_HOST/api/health"`. After switching from HTTP, invalidate old sessions and rotate shared demo passwords.

## How the VM calls the model

The app calls the OpenAI API (decision `ymarwaha/039`). The VM's `/srv/app/.env` sets `MODEL_PROVIDER=openai` and `OPENAI_API_KEY`, the team's key from <https://platform.openai.com/api-keys>. `MODEL_NAME` and `EMBEDDING_MODEL` default to `gpt-6.1-terra` and `text-embedding-3-small` in `docker-compose.yml`, so the `.env` needs a line only to change them. Without the key, every reading fails with a `ModelError` that names `OPENAI_API_KEY`.

The key is the one model secret, so it lives only in that `.env` (created with `umask 077`, readable by its owner only), never in the repository, GitLab or a chat. `app/config.py` holds it as a `SecretStr`, which prints masked, so the settings never show it in a log. To rotate it, make a new key, replace the line, run `docker compose up -d` in `/srv/app`, then revoke the old key.

Before the switch, the VM called Gemini on Vertex AI as `careloop-vm`, which had `roles/aiplatform.user` for that. The role is no longer needed; remove it, and the old `GOOGLE_CLOUD_PROJECT` and `GOOGLE_CLOUD_LOCATION` lines in the VM's `.env`, which nothing reads now:

```bash
gcloud projects remove-iam-policy-binding qna-ymarwaha --member "serviceAccount:careloop-vm@qna-ymarwaha.iam.gserviceaccount.com" --role roles/aiplatform.user --condition None
```

The VM still runs as `careloop-vm` rather than the default Compute Engine service account, which has Editor on the whole project.

Docker Compose builds `DATABASE_URL` from `POSTGRES_PASSWORD`, so `.env` on the VM needs `POSTGRES_PASSWORD`, generated on the VM by `openssl rand -hex 24`. A `DATABASE_URL` line in that `.env` is not used by the containers. For the synthetic users to exist, the `.env` also needs `SEED_PASSWORD`, generated the same way and shared with the team privately.

## Check: the worker calls Vertex AI with no key file (2026-12-02, YT6CP2)

This checked the Vertex AI setup used before the switch to OpenAI, and is kept as the record of `YT6CP2`. It no longer describes the VM: the model now needs `OPENAI_API_KEY` in the VM's `.env`.

Done from a laptop signed in to `qna-ymarwaha`, with read-only commands. Nothing on the VM was changed.

| Check | Command | Found |
|---|---|---|
| VM identity | `gcloud compute instances describe careloop-server --zone us-central1-a --format "yaml(status,serviceAccounts)"` | `RUNNING`, runs as `careloop-vm@qna-ymarwaha.iam.gserviceaccount.com`, scope `cloud-platform` only. |
| Worker is up | `docker ps` over `gcloud compute ssh --tunnel-through-iap` | `app-worker-1` up on the backend image, beside `api`, `web`, `redis` and `db`. Its log shows `Listening on documents`. |
| No credential setting | Variable names only, from `/srv/app/.env` and each container's environment | `GOOGLE_APPLICATION_CREDENTIALS` is set nowhere. `.env` has `DATABASE_URL`, `MODEL_PROVIDER`, `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION`, `MODEL_NAME`, `SEED_PASSWORD`. |
| No key file | `grep` for `"private_key"` in `/srv`, `/home`, `/root`, `/etc`, `/opt` and the Docker volumes; `find` for `*.json`, `*.p12`, `*.pem` in the worker container | No match on the server. The container holds only the system CA certificates. |
| Real call | In the worker container, `google.auth.default()` and `get_model_client().embed(...)` | The credential is `google.auth.compute_engine.credentials.Credentials`, which has no signing key: it comes from the metadata server. Five embedding requests to Vertex AI succeeded. |

The worker log had no earlier Vertex call, because it had been up for only 24 minutes, since the last deploy, and held no document jobs. The embedding call above is the evidence that it reaches Vertex AI. Reading a document uses the same credential and the same `ModelClient`, so it takes the same path. The call was run by hand and stored nothing.

## Seed data (2026-12-03, DT6CP1)

The deployed database holds the three seed users and the eight synthetic patients with their 24 documents from `data/`. `deploy-on-vm.sh` makes the users on every deploy. The patients and documents went in once, from a laptop, through the public API with `data/seed_app.py` (decision `dgupta57/027`). From `data/`:

```bash
read -s "SEED_PASSWORD?Seed password: " && export SEED_PASSWORD && echo
BASE_URL=https://$SITE_HOST/api .venv/bin/python seed_app.py
```

This is zsh, the macOS default; in bash use `read -rsp 'Seed password: ' SEED_PASSWORD`. `read -s` waits for the VM's `SEED_PASSWORD` without any echo, so run the second line on its own once it is typed. A sign-in refusal means the password typed is not that one. Running the seed again is safe: it uploads only files the patient does not already have, compared by their bytes.

| | Before | After the seed | After the cleanup |
|---|---|---|---|
| Users | The three seed users, active | Same | Same |
| Patients | 3: SYN-00002, SYN-00003, SYN-00005 | 8 | 8 |
| Documents | 9, all Done | 27, all Done | 24, all Done |
| Assigned | Nurse to 1 patient, clinician to 3 | Both to all 8 | Same |
| Conflicts on SYN-00002, the decoy | Not counted | 4 open C1 | 0 |

The seed created the five missing patients, assigned the nurse to SYN-00003 and SYN-00005, and uploaded 18 documents, which Gemini, the model then, read to Done, with 2 to 12 facts each. SYN-00003's and SYN-00005's existing documents were the same bytes as `data/documents/`, so it uploaded nothing for them.

SYN-00002's three documents had been uploaded by hand on 2026-12-02 as `*_SYN-00002.pdf`. Their bytes matched no version of `data/documents/` or `data/fairness/`, and they listed metformin 1000 mg once daily, so the seed uploaded the real three beside them. Conflict detection then paired the two sets into 4 C1 conflicts on the patient that must have none. With the agreement of the team member who tested on that data, they were removed on 2026-12-03 in one transaction, with everything built from them: 15 facts, 9 fact reviews, the patient's one summary, and their chunks, pages and extraction runs. Their 3 stored files were deleted too. The audit log keeps its entries. A `pg_dump` taken just before is `~/careloop-before-cleanup-2026-12-03-2210.sql.gz` in `dgupta57`'s home folder on the VM, readable by its owner only.

Gemini read the decoy correctly: "Glucophage XR 500 mg ... BID" on the discharge summary and "metformin 500 mg ... twice daily" on the prescription raise no conflict, before or after the cleanup.

## Who can sign in

OS Login ties each sign-in to a Google account: nobody shares SSH keys, and access is a set of IAM roles in `qna-ymarwaha`. Yug owns the project. Samarth, Devansh and Rishabh each have:

| Role | Where | Why |
|---|---|---|
| `roles/compute.osAdminLogin` | project | Sign in with `sudo`, which Docker needs: logs, restarts, `docker compose exec` to seed the database. |
| `roles/compute.viewer` | project | Lets `gcloud compute ssh` find the VM. |
| `roles/iap.tunnelResourceAccessor` | project | Sign in through Google's tunnel (`--tunnel-through-iap`) if port 22 is ever closed. |
| `roles/iam.serviceAccountUser` | the `careloop-vm` service account only | OS Login requires it, because the VM runs as that account. |

Recording the model's answers to the synthetic documents as test fixtures (`DT5CP1`) needs no Google Cloud role, only `OPENAI_API_KEY` in the recorder's `.env` (`backend/tests/model_responses/README.md`). Devansh had `roles/aiplatform.user` on the project, granted 2026-11-29, to record them with Gemini; if he still has it, remove it:

```bash
gcloud projects remove-iam-policy-binding qna-ymarwaha --member "user:<netid>@wisc.edu" --role roles/aiplatform.user --condition None
```

A teammate signs in with `gcloud auth login` (their UW account), then the command in **Sign-in** above.

To give someone access, run each role for their email:

```bash
gcloud projects add-iam-policy-binding qna-ymarwaha --member "user:<email>" --role roles/compute.osAdminLogin --condition None
gcloud projects add-iam-policy-binding qna-ymarwaha --member "user:<email>" --role roles/compute.viewer --condition None
gcloud projects add-iam-policy-binding qna-ymarwaha --member "user:<email>" --role roles/iap.tunnelResourceAccessor --condition None
gcloud iam service-accounts add-iam-policy-binding careloop-vm@qna-ymarwaha.iam.gserviceaccount.com --project qna-ymarwaha --member "user:<email>" --role roles/iam.serviceAccountUser
```

To revoke it, run the same four commands with `remove-iam-policy-binding` in place of `add-iam-policy-binding`. The next sign-in is refused; a session already open stays open until it ends, so restart the VM to cut it at once. To see who has access now:

```bash
gcloud projects get-iam-policy qna-ymarwaha --flatten bindings --filter "bindings.members:user" --format "table(bindings.role, bindings.members)"
```

## Rebuild it

Run these on a machine signed in with `gcloud auth login`, as a project owner.

```bash
gcloud services enable compute.googleapis.com --project qna-ymarwaha
gcloud iam service-accounts create careloop-vm --display-name "CareLoop VM" --project qna-ymarwaha
gcloud compute instances create careloop-server --project qna-ymarwaha --zone us-central1-a --machine-type e2-medium --image-family ubuntu-2404-lts-amd64 --image-project ubuntu-os-cloud --boot-disk-size 30GB --address 136.119.111.84 --tags http-server,https-server --service-account careloop-vm@qna-ymarwaha.iam.gserviceaccount.com --scopes cloud-platform --metadata enable-oslogin=TRUE
```

Then, on the VM:

```bash
curl -fsSL https://get.docker.com | sudo sh && sudo usermod -aG docker $USER
```

Sign out and back in, then create `/srv/app/.env` with `umask 077`, using the variables from `.env.example`. Set `POSTGRES_PASSWORD` to a password generated on the VM; never copy it from a laptop or a chat. Set `MODEL_PROVIDER=openai` and `OPENAI_API_KEY` (see "How the VM calls the model").

Then, for the deploy job, run this as an owner (in Cloud Shell, for example). It stops at the first error; if it stops partway, run only the commands after the failed one. It prints the three values the `deploy` job in `.gitlab-ci.yml` uses.

```bash
( set -e
PROJECT_ID=qna-ymarwaha
GITLAB_PROJECT=cdis/cs/courses/aicoding/fa26/student-repos/final-project/project-31-mentis
ZONE=us-central1-a
VM=careloop-server
SA=careloop-deployer@$PROJECT_ID.iam.gserviceaccount.com
gcloud config set project $PROJECT_ID
PROJECT_NUMBER=$(gcloud projects describe $PROJECT_ID --format='value(projectNumber)')

# APIs for token exchange, SSH through Google's IAP proxy, and OS Login
gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com iap.googleapis.com oslogin.googleapis.com

# Accept ID tokens from git.doit.wisc.edu, but only from this repo's protected main branch
gcloud iam workload-identity-pools create careloop-gitlab --location=global --display-name="CareLoop GitLab CI"
gcloud iam workload-identity-pools providers create-oidc gitlab --location=global --workload-identity-pool=careloop-gitlab \
  --issuer-uri=https://git.doit.wisc.edu --allowed-audiences=https://git.doit.wisc.edu \
  --attribute-mapping='google.subject=assertion.project_id + ":" + assertion.ref,attribute.project_path=assertion.project_path' \
  --attribute-condition="assertion.project_path == '$GITLAB_PROJECT' && assertion.ref == 'main' && assertion.ref_protected == 'true'"

# The identity the deploy job becomes. It may sign in as admin to careloop-server only.
gcloud iam service-accounts create careloop-deployer --display-name="CareLoop deploy job"
retry() { for i in 1 2 3 4 5 6 7 8 9 10 11 12; do "$@" && return; echo "Not ready yet, retrying in 10s..."; sleep 10; done; return 1; }
retry gcloud compute instances add-iam-policy-binding $VM --zone=$ZONE --role=roles/compute.osAdminLogin --member=serviceAccount:$SA --format=none
# gcloud has no command to grant the IAP tunnel on one VM, so this is project-wide. The tunnel
# only reaches port 22; signing in still needs the admin login above, which is on careloop-server only.
retry gcloud projects add-iam-policy-binding $PROJECT_ID --role=roles/iap.tunnelResourceAccessor --condition=None --member=serviceAccount:$SA --format=none
retry gcloud projects add-iam-policy-binding $PROJECT_ID --role=roles/compute.viewer --condition=None --member=serviceAccount:$SA --format=none
# OS Login on a VM that runs as careloop-vm also needs permission to act as that account
retry gcloud iam service-accounts add-iam-policy-binding careloop-vm@$PROJECT_ID.iam.gserviceaccount.com --role=roles/iam.serviceAccountUser --member=serviceAccount:$SA --format=none
retry gcloud iam service-accounts add-iam-policy-binding $SA --role=roles/iam.workloadIdentityUser --format=none \
  --member="principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/careloop-gitlab/attribute.project_path/$GITLAB_PROJECT"

# SSH reaches the VM only through Google's IAP range
gcloud compute firewall-rules describe allow-ssh-from-iap >/dev/null 2>&1 || \
  gcloud compute firewall-rules create allow-ssh-from-iap --network=default --direction=INGRESS --allow=tcp:22 --source-ranges=35.235.240.0/20

echo "Send these three lines to Samarth for the deploy job:"
echo "    CLOUDSDK_CORE_PROJECT: $PROJECT_ID"
echo "    WIF_PROVIDER: projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/careloop-gitlab/providers/gitlab"
echo "    DEPLOY_SA: $SA"
)
```

## Cost

The VM costs about $0.034 an hour (about $25 a month) while it runs; the disk costs about $1 a month. The static IP is free while it's attached to a running VM. After grading, delete the VM and release the IP.
