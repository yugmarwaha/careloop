# 026: An error with no sentence of its own shows a plain one, not the HTTP status text

- **Date:** 2026-12-03
- **Status:** Accepted
- **Checkpoint:** None (found checking the sign-in screen end to end after decision `025`)

## Context
`request()` in `frontend/src/api/client.ts` shows the backend's `detail` when it is a string and otherwise falls back to the HTTP status text. The fallback came with the scaffold, and its test only required that some message appear. With the stack running and the API stopped, nginx answers `/api/*` with its own 502 HTML page, and the sign-in screen showed "Bad Gateway". The deployed app does the same for the seconds the API restarts on each deploy, and every screen shares the client, so any of them can show "Bad Gateway", "Gateway Time-out" or "Internal Server Error". FastAPI's 422 sends a list rather than a sentence, so it showed "Unprocessable Content". On sign-in that happened for an email over 254 characters, the limit `LoginRequest` sets.

## Decision
- `fallbackMessage(response)` in `client.ts` gives the message when the body has no string `detail`. Any 5xx gets "The CareLoop server is not answering. Try again in a minute." A 422 gets "CareLoop could not use what was sent. Check the details and try again." Anything else keeps the status text, or "Request failed (status)." when there is none.
- The backend's own `detail` always wins, so a 503 such as "The database is not answering." keeps its words.
- The sign-in email field takes `maxLength={254}`, so the browser stops at the backend's limit and the 422 cannot happen from that screen.

## Rejected
- **Handling the 502 in `SignInPage` only.** Every screen calls through `request()`, so a fix in one page would leave the rest showing "Bad Gateway". The client is where the message is decided.
- **Turning FastAPI's 422 list into field-by-field messages.** Each screen already limits its fields, so a 422 means a bug, not a user mistake, and one sentence is enough.
- **Retrying a 502 automatically.** A retry could send a review action twice if the first one reached the API before the error. The user decides when to try again.

## Consequences
No screen shows an HTTP status phrase for a server error. `routes.test.tsx` covers each fallback and the backend's own words winning, and `auth.test.tsx` covers sign-in with nginx's 502 page and the email's length limit.
