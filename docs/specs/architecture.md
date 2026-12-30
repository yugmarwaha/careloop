# Architecture and shared interface

The stack, and the rules every screen follows.

## Stack

| Part | Technology and version | Notes |
|---|---|---|
| Frontend | React 19, TypeScript 5, Vite 6, React Router 7; Lucide icons; IBM Plex Sans and Mono from `@fontsource`; Vitest 4 and Playwright for tests | Served by nginx 1.27 in Docker. It calls the backend only through `/api`, and loads no font or script from another site. |
| Backend | Python 3.12, FastAPI, Pydantic 2, SQLAlchemy 2, Alembic; an RQ worker with Redis 7; pypdf for a PDF's own text | The API answers at once; the worker reads documents in the background. |
| Database | PostgreSQL 16 with pgvector | One database for the tables and the embeddings, so every search filters by patient in SQL. |
| Model provider and model | The OpenAI API, through the `openai` Python SDK 3.x: `gpt-6.1-terra` (`MODEL_NAME`) through the Responses API; `text-embedding-3-small` (`EMBEDDING_MODEL`) for embeddings, cut to 768 numbers. Needs `OPENAI_API_KEY` (decision `ymarwaha/039`) | `backend/app/model_client.py`: 60-second timeout, 3 retries (the SDK's own are off), strict JSON-schema output, checked vectors. Tests and CI use fakes. |
| Hosting | Google Compute Engine e2-medium VM `careloop-server` (`us-central1-a`), Ubuntu 24.04, Docker Compose, with Caddy for HTTPS | Details and rebuild steps in `docs/deployment.md`. |

Exact versions are in `frontend/package-lock.json`, `backend/requirements*.txt` and `docker-compose.yml`.

## Every screen

- **Navigation.** Every role uses the [shared rail and account menu](../design/shared.md#rail). Staff keep Worklist, Patients and Saved. Admins keep Users with access and audit on the same page. Patients keep their five portal destinations. Remember collapse and width preferences, including resize for admins and patients. The menu links to My account and offers English or Spanish, light or dark previews and **Log out**. Settings update immediately and stay in this browser. Clinical text is never translated.
- **Words and colour.** Every status is said in words with an icon. What each colour means is in `frontend/src/styles/README.md`.
- **Not found.** An unknown address and a patient the user cannot see show the same page.

## API

| Method | Path | What it does | Who can call it |
|---|---|---|---|
| `GET` | `/health` | Liveness check for Docker Compose and the deploy job. Touches no database. | Anyone |

## Done when

| Feature | Done when |
|---|---|
| Accessibility | Every screen can be used with the keyboard alone, with a visible focus ring and a skip link to the main content. Every control has a name a screen reader can read, and an icon-only one shows it in a tip. Text and control colours meet WCAG 2.1 AA contrast (`frontend/src/styles/tokens.test.ts`), and no status is shown by colour alone. After an action that removes or disables the control pressed, focus moves to where the work continues, never to the page top, and each result (an upload, a reading finished, a summary ready, search results, an access change) is announced in a status region (decision `raggarwal24/010`). |

## Known gaps

Small labels are under 14 px: 13 px on badges, and 12 px and 11 px in the shared rail.

## Not built

FHIR export, handwritten notes, and highlights drawn on the PDF page itself.
