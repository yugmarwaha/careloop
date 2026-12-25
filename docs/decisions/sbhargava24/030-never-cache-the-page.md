# 030: Send the page with no-cache and keep only the hashed bundles

- **Date:** 2026-12-04
- **Status:** Accepted
- **Checkpoint:** None (found when a local rebuild left the browser on the build before)

## Context
`frontend/nginx.conf` sent `index.html` with only `Last-Modified` and an `ETag`, and no `Cache-Control`. A browser may then keep the page for a while without asking (heuristic freshness), and it keeps one copy per path, so `/patients` and `/patients/5/timeline` can come from different builds. After a rebuild the browser showed the old patient list on one path and the new allergy band on another. On the VM every merge to `main` deploys a new build, so a clinician could keep the build before, with its bugs, after the fix was live. Worse, the old page asks for bundles by their old hashes, which the new build does not have, and `try_files $uri /index.html` answered those with the page itself, which the browser cannot run as a script, so the screen stays blank. The VM answers that way today.

## Decision
- `location /` adds `Cache-Control: no-cache`. The browser asks every time, and an unchanged page is a 304 of no body, so this costs one small request per load.
- `location /assets/` holds Vite's content-hashed bundles, styles and fonts. It adds `Cache-Control: public, max-age=31536000, immutable`, because a file there never changes under its name, and answers a missing file with 404 (`try_files $uri =404`).
- `smoke-test.sh` checks both on every pipeline: the page and a screen's path carry `no-cache`, and a missing bundle is refused. It reads headers with curl on a laptop and busybox `wget -S` in the CI image; the check was run against the VM, where it fails.

## Rejected
- **`no-store` on the page.** It also forbids the 304, so every load downloads the page again, for no gain over `no-cache`.
- **A short `max-age` on the page.** A deploy would still reach some browsers minutes late, and the missing-bundle failure would remain for that time.
- **A service worker that reloads on a new version.** It adds an update flow and its own caching bugs for a problem one header solves.

## Consequences
A deploy reaches every browser on its next page load. Copies cached before this change expire on their own. Bundles are never downloaded twice.
