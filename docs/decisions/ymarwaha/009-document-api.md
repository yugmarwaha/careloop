# 009: Uploads are judged by their first bytes, stored under random names, and capped per user

- **Date:** 2026-11-25
- **Status:** Accepted
- **Checkpoint:** YT4CP5

## Context
Uploaded files come from a browser, so their name and Content-Type can be anything. Gemini reads whatever we store, and each upload costs a model call. The spec asks for PDF, PNG or JPG up to 10 MB, a refusal message that names the file, Retry without a new upload, and access for assigned staff only.

## Decision
- `app/uploads.py` reads the file's first bytes and accepts only the PDF, PNG and JPG signatures. It reads at most one byte past 10 MB. nginx refuses request bodies over 11 MB before they reach the API, so a huge upload never fills the API's temporary files.
- Files are stored as `<patient_id>/<random id>.<ext>` in the upload folder. The uploaded name is kept for display only, with any folders stripped. Only `uploads.py` knows this layout; the worker will open files through `path_of`.
- Each user may upload 50 documents in any 24 hours (`UPLOAD_LIMIT_PER_DAY`). The count comes from the `documents` table. Retry does not count, because it reuses the stored file.
- If Redis is down, the upload is still saved, as Failed with a reason, so the user presses Retry instead of uploading again.
- Retry is one `UPDATE … WHERE status = 'failed'`, or Queued or Reading untouched for longer than the 10-minute job timeout, so a double click queues the document once. The stuck cases cover a worker that died mid-read and a job lost from Redis. Redis also saves its queue to disk (`--appendonly yes` on the `redisdata` volume), so a plain restart keeps the jobs. Requeueing a document that was only waiting is harmless, because the worker claims each document once.
- Admins get 403 before any lookup. A document the user may not see answers 404, the same as a missing one, so ids cannot be probed.

## Rejected
- **`python-magic` (libmagic) to detect types.** It needs a system library in the Docker image and knows hundreds of types we would only have to refuse. Three signatures cover what we accept.
- **Trust the extension or the Content-Type.** A `.pdf` named HTML file would reach the browser and Gemini.
- **Store files under the uploaded name.** A name like `../../x` could pick where the file lands, and two uploads of `scan.pdf` would collide.
- **A Redis counter for the limit.** It would be exact under concurrent uploads, but adds a second source of truth. Two uploads at the same moment can pass at 49; one extra document does not change the cost bound.
- **20 uploads a day.** Too tight for demos and evaluation runs with 24 synthetic documents.
- **Refuse the upload when Redis is down.** The user would have to find and send the file again.
- **Retry only Failed documents.** A document whose job was lost would stay Queued forever, with no button that helps.

## Consequences
- `UPLOAD_LIMIT_PER_DAY` must be listed in `docker-compose.yml` to reach the containers; Compose passes only the variables it names.
- A body over 11 MB gets nginx's own 413 page, not JSON. The upload screen (YT4CP7) should check the size before sending, so the user still sees a message that names the file.
- The worker (YT4CP6) opens files with `app.uploads.path_of(document.storage_path)`.
- Adding a file type means one new signature line in `uploads.py`, and Gemini must accept that type.
- `smoke-test.sh` still adds its document directly; YT4CP6 switches it to `POST /patients/{id}/documents`.
