# frontend

The CareLoop web app: React and TypeScript, built with Vite. It calls the backend only through `/api`, which the Vite dev server (in development) or nginx (in Docker Compose) forwards to FastAPI.

| Path | Purpose |
| --- | --- |
| [`src/`](src/README.md) | React entry point, routes, API client, components, pages and unit tests. |
| `index.html`, `public/favicon.svg` | Vite entry page and icon. Keep the icon in sync with [BrandMark](src/components/BrandMark.tsx). |
| `vite.config.ts` | Development API proxy and Vitest configuration. |
| `package.json`, `eslint.config.js`, `tsconfig*.json` | Scripts, lint rules and TypeScript projects. Render untrusted text as text. ESLint rejects raw HTML insertion. |
| [`e2e/`](e2e/README.md), `playwright.config.ts` | Browser coverage with synthetic API responses. |
| `Dockerfile`, `nginx.conf`, `.dockerignore` | Production build, API forwarding, cache policy and fallback to the app for client routes. |

## Run it

With Node 20.19 or newer and [Docker Compose running](../README.md), run from `frontend/`:

```bash
npm ci
API_URL=http://localhost:8080/api npm run dev
```

Open `http://localhost:5173`. For a standalone backend on port 8000, omit `API_URL`.

## Check it

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

[GitLab's `frontend-browser-tests` job](../.gitlab-ci.yml) installs full Chromium for native autofill tests and runs the [browser suite](e2e/README.md). Use the ChatGPT in-app browser for local review.

The browser tests start Vite on port 5197 with synthetic API responses. Inspect `test-results/` for screenshots of brief states.
