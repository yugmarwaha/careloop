# 027: Seed the patients and documents through the public API, from a laptop

- **Date:** 2026-12-03
- **Status:** Accepted
- **Checkpoint:** DT6CP1

## Context

`DT6CP1` puts the synthetic users, patients and documents on the deployed database. `python -m app.seed` makes only the three users, and `deploy-on-vm.sh` already runs it on every deploy. Nothing made the eight patients or uploaded their 24 documents. The backend image is built from `backend/`, so `data/documents/` is not on the VM. The deployed database already held three of the patients, made by hand while the app was tried: two not assigned to the seed nurse, and one whose documents had been uploaded under other names (`lab_report_SYN-00002.pdf`).

## Decision

`data/seed_app.py`, run from a laptop against `BASE_URL`, does it through the same routes a person uses:

- It signs in as the seed nurse and the seed admin with `SEED_PASSWORD`, read from the environment only, and finds the nurse's and the clinician's ids with `GET /admin/users`.
- For each patient in `labels.json`, the nurse calls `POST /patients`. On 409 the admin finds the patient by MRN with `GET /admin/patients`, because the nurse's list holds only her own patients.
- The admin then assigns the nurse and the clinician. A 409 means the assignment exists. Only then does the nurse upload, so every upload has access, whoever made the patient.
- The nurse uploads each labelled document the patient does not have yet, with its `doc_type` and `document_date`. "Has it" means a stored file with the same SHA-256: the script downloads each of the patient's documents with `GET /documents/{id}/file` and compares. Then the script polls until none is Queued or Reading, prints each one's status and fact count, and exits with 1 if any is not Done.

## Rejected

- **Extend `app.seed` to create them inside the `api` container.** It would need `data/` in the backend image, or a `docker compose cp` to the VM before each run, and it would write rows straight into the tables. That skips the upload check, the upload limit and the audit entries that a real upload gets, and the documents would still have to be queued by hand.
- **Run the seed from `deploy-on-vm.sh` on every deploy.** Each deploy would read any missing documents with the real model, which costs money and takes minutes inside a job that should only swap images. Seeding once, by hand, is what the checkpoint asks for.
- **Skip a patient that already exists.** A patient made by someone else would never get the nurse, the clinician or its documents.
- **Compare documents by file name.** Cheaper, with no download, but a copy uploaded under another name, as on the VM, would be read again, and its facts and conflicts would show twice. A file that kept its name but changed would be skipped.
- **Have the seed delete hand-made documents.** It would lose what people reviewed on them, on any database people have used.
- **Find existing patients with the nurse's `GET /patients`.** It lists only the patients assigned to her, so a patient someone else made looks missing, and creating it again answers 409.

## Consequences

The same command seeds a local stack and the VM, and `DT11CP1` can reuse it to put the demo patients back. Every seeded document goes through the deployed worker and the real model, so the seed also checks the main pipeline end to end.

SYN-00002's hand-made set contradicted its labels and made 4 false C1s, so it was removed once, by hand, with the team's agreement (`docs/deployment.md`, "Seed data"). The seed itself never deletes.

A rerun downloads every document the seeded patients have, to hash it: 24 small files, a few MB. A labelled document someone uploaded and then edited counts as different and is uploaded beside it. The seed needs the seed users' password on the laptop that runs it. It reaches the script through the environment, never as an argument or in a prompt.
