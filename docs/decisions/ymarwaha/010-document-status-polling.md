# 010: The Documents tab reloads its list every 2 seconds while a document is moving

- **Date:** 2026-11-28
- **Status:** Accepted
- **Checkpoint:** YT4CP7

## Context
The worker reads a document in 10 to 60 seconds, and the acceptance criteria ask that the list show the current status without a page reload while the nurse keeps working. The browser has to learn when a document moves from Queued to Reading to Done or Failed.

## Decision
- The Documents tab reloads `GET /patients/{id}/documents` every 2 seconds (`POLL_MS`) while any document is Queued or Reading, and stops as soon as none is. A quiet list costs no requests.
- The patient workspace (`PatientWorkspace.tsx`) is the frame: heading, tabs, and one child route per tab, so each teammate's screen (facts, conflicts, timeline, summary) adds a tab without touching the others.
- The browser checks only what would never reach the backend's message: no file, an empty file, or one over 10 MB, because nginx answers a body over 11 MB with its own HTML page. The type is left to the backend's first-bytes check, the one place that decides it.
- `formatDate` and `errorMessage` moved to `src/format.ts` and `src/api/client.ts`, shared with the admin screen. `formatDate` reads a date with no time as that calendar day: `new Date("2026-10-02")` is 1 Oct anywhere west of London.

## Rejected
- **Server-sent events or a WebSocket.** Instant updates, but a second kind of endpoint, a long-lived connection through nginx, and a way to publish the worker's changes to the API. Reading takes seconds, so 2 seconds of delay is not noticed.
- **Reload on a timer all the time.** Wastes requests on a list where nothing is moving, which is most of the time.
- **Reload one document at a time (`GET /documents/{id}`).** One request per moving document instead of one for the list, and the list still needs a reload for counts and order.
- **Check the file type in the browser too.** A second copy of the rule, and the browser's guess comes from the name, which is the thing we refuse to trust.

## Consequences
- The polling lives in one `useEffect` in `DocumentsPage.tsx`; a screen that needs the same, such as the summary while it generates, can reuse the pattern.
- The heading shows "Patient workspace" until Devansh's patient API (DT4CP3) can give the name and MRN; his schedule row says where.
- The mock-up's "Reading · step 2 of 4" needs the worker to report its step; the list shows "Reading" until it does.
