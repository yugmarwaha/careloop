# frontend

The CareLoop web app: React and TypeScript, built with Vite. It calls the backend only through `/api`, which the Vite dev server (in development) or nginx (in Docker Compose) forwards to FastAPI.

| File | What it is |
|---|---|
| `src/api/client.ts` | The one way to call the backend: `api.<endpoint>()` returns typed JSON or throws `ApiError`, whose message is safe to show: the backend's own `detail` when it sends one, otherwise a plain sentence (a 5xx, such as nginx's page while the API restarts, says the server is not answering). Each new endpoint gets a function here; the admin's are marked as such. Any 401 calls the handler the auth context sets, which returns the app to sign-in. `errorMessage(caught)` is the text every screen shows for a failed call. The document calls upload as multipart form data, and `documentFileUrl` (or `documentPageUrl`, at one page) is where the browser opens a stored file. The fact review calls send every decision with an optional note; a correction sends the whole set of values, and an approval of a fact that `needs_acknowledgement` sends `acknowledge_unverified`. The conflict calls resolve with a note, which the backend requires, and dismiss with an optional one; `NOTE_MAX` is the longest note either keeps. `changePassword` is any user's own password change. `api.portal` (`portalApi`) holds the patient portal's calls, whose URLs hold no patient id, with their types (`PortalItem`, `PortalRecord`, `PortalDocument`, `Concern`, `PortalOverview` and the rest), and `portalFileUrl` opens one of the patient's own documents. |
| [`src/auth/`](src/auth/README.md) | Who is signed in (`useAuth()`), restored from the session cookie on load, and `RequireRole`, the route guard every screen sits under. |
| `index.html`, `src/main.tsx`, `src/App.tsx` | The page Vite serves, which links the browser icon and loads `main.tsx`; it renders `App` in React's strict mode with `index.css`, and `App` puts `routes` in a browser router. |
| `public/favicon.svg` | The browser icon: the CareLoop mark (`src/components/BrandMark.tsx`) as an SVG, so it is sharp at every size. Vite copies `public/` to the build's root as it is. Change it with the mark. |
| `src/routes.tsx` | Every screen's route, each under a `RequireRole` guard for the roles that may use it. `/` sends a signed-in user to their role's first screen: `/patients` for staff, `/admin` for admins, `/portal` for a patient. `/account` is open to every role. A new screen adds its route here. `/patients/:patientId` is the patient workspace, with one child route per tab. |
| `src/Layout.tsx`, `src/Layout.test.tsx` | The shared skip link and main content, with role-specific navigation and an account menu when signed in. The sign-in page has no header or rail. |
| `src/AccountMenu.tsx` | The top bar's one control (decision `ymarwaha/035`): a button with a person icon, the user's name (the icon alone under 768 px) and a chevron, named by full name and role, opening a panel with a profile band (initials avatar, name, role pill, email), **Language** and **Appearance** as radio groups (one tab stop, arrows move and choose) and **Log out**. Focus moves in on opening; Escape, a click elsewhere or tabbing out closes it. Tested in `Layout.test.tsx` and `src/auth/auth.test.tsx`. |
| `src/RailResizer.tsx` | The handle on the wide rail's right edge (decision `ymarwaha/035`): drag to set the width (pointer capture; below 140 px it collapses, from the icons it widens), double-click for 220 px, and a focusable `separator` with arrows, Home and End. Writes the `railWidth` and `rail` preferences. Tested in `Layout.test.tsx`. |
| `src/RailPatients.tsx` | The wide rail's list of the user's assigned patients (decision `ymarwaha/033`): `GET /api/patients` on mount and on each navigation, no poll, nothing while loading or after a failed first load; each a link to `/patients/:id` showing the first name (with the last initial where two share one), the full name in a `Tip` and in the link's name, the open one `aria-current`, with a quiet count of open work from `workCounts`; above the names a search field filters them with the patient list's `matchesPatient` (name or MRN, ignoring case and accents), with a clear button, Escape to clear, the down arrow into the names, and "No match" in a status line (decision `ymarwaha/035`). The shell mounts it only while the list shows; `Layout.test.tsx` tests it. |
| [`src/preferences/`](src/preferences/README.md) | Light or dark, English or Spanish, and the rail's width and patient list (`usePreferences()`), remembered in this browser and set on `<html>`, and the interface's words in each language (`useText()`). Clinical text is never translated. |
| [`src/pages/`](src/pages/README.md) | One component per screen, each with its test file against a fake backend: sign-in, the patient workspace and its tabs (Documents, Facts with the evidence search, Possible conflicts, Timeline, Summary), admin, and the not-found page. |
| [`src/components/`](src/components/README.md) | The shared components every screen builds from: buttons, labelled fields, status labels, notices, cards, the page heading, and tabs. |
| [`src/styles/`](src/styles/README.md) | The design tokens (colours with one meaning per hue, type scale, spacing) and the test that keeps their contrast at WCAG AA. |
| `src/format.ts` | `formatDate`, the one way screens write dates ("2 Oct 2026"), `formatDateTime` for a moment ("18 Oct 2026, 4:10 PM"), `shortName` ("P. Nair", for statuses, Decided by columns and history), `documentTypeName` ("Lab report"), `patientDocType` (the same, but "Other document" for one CareLoop could not tell, for the portal), `patientDetails` ("SYN-00412 · 58 y · Male", leaving out what is not known) and `ageAndSex` ("58 y · Male", "58 años · Hombre") for the patient list, where the MRN has its own column; these two take the words (`text` from `useText()`) so the age and sex follow the language. A date with no time is read as that calendar day in every time zone; `format.test.ts` checks it. |
| `src/evidence.ts` | `findQuote` and `highlight`: where a fact's quote is on its page, matching any case and any line breaks, and the page cut into plain and marked runs for the screen to render as text. The fact review uses it; the conflicts screen can too. `evidence.test.ts` checks it. |
| `src/facts.ts` | `factText`, the one way screens write a fact in words ("metformin 500 mg twice daily", "potassium 4.3 (no unit)"), `kindName` and `KIND_ORDER` for grouping facts by kind, and `drugClassName` ("ACE inhibitors") for a drug class from normalization. `facts.test.ts` checks each kind. |
| `src/index.css` | Base styles, keyboard focus, tables, app shell, account menu and responsive sign-in card. |
| `src/routes.test.tsx` | Tests for the routes and the API client (error messages, also when the server sends no sentence, the 401 handler, empty 204 answers), with `fetch` stubbed. |
| `src/test-routes.ts` | `expectPath`, the one way a test checks the URL. It waits for a redirect to finish, because a screen's text can show before `<Navigate>` has moved. |
| `src/test-setup.ts` | Runs before every test file: the jest-dom matchers, cleanup after each test, and a 5-second wait for every `findBy` and `waitFor`, because CI's shared runner can be 20 times slower than a laptop (decision `sbhargava24/018`). |
| `vite.config.ts` | The `/api` proxy for development and the test setup (Vitest, jsdom, and 15 seconds per test, above the 5-second wait). |
| `package.json`, `eslint.config.js`, `tsconfig*.json` | The packages and the `dev`, `build`, `lint`, `typecheck` and `test` scripts; ESLint's rules (any warning fails; `no-restricted-syntax` bans `dangerouslySetInnerHTML`, `innerHTML` and `insertAdjacentHTML`, so untrusted text is always shown as text, decision `raggarwal24/011`); and the TypeScript settings for the app (`tsconfig.app.json`) and for the Vite config (`tsconfig.node.json`). |
| `Dockerfile`, `nginx.conf`, `.dockerignore` | Build the app, then serve it with nginx and forward `/api` to the `api` container. nginx sends the page with `Cache-Control: no-cache`, so a browser asks again on each load and gets a new deploy at once, keeps the content-hashed files in `/assets/` for a year, and answers a missing one with 404, never the page (decision `sbhargava24/030`). `.dockerignore` keeps `node_modules` and `dist` out of the build. |

## Run it

With Node 20.19 or newer, from `frontend/`, and the backend running on port 8000:

```bash
npm ci
npm run dev
```

Then open `http://localhost:5173`. To point the proxy elsewhere, set `API_URL`.

## Check it

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

For browser checks, install full Chromium for native autofill tests once after `npm ci` and again when Playwright changes.

```bash
npx playwright install --no-shell chromium
npm run test:browser
```

The browser tests start Vite on port 5197 and use synthetic sign-in responses. They check keyboard focus, pending requests, immediate redirects, invalid credentials, retries and outages. Inspect `test-results/` for screenshots of brief states. GitLab runs these checks in `frontend-browser-tests` alongside lint, type checks and unit tests.
