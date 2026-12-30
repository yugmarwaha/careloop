# Frontend source

| Path | Purpose |
| --- | --- |
| `main.tsx`, `App.tsx` | Mount React in strict mode, load global styles and start the browser router. |
| `routes.tsx` | [Authentication](auth/README.md) and role guards. Staff start at `/patients`, administrators at `/admin` and patients at `/portal`. All roles share `/account`. |
| [`pages/`](pages/README.md) | Screen components, chart tabs, administrator tools and patient portal. |
| [`components/`](components/README.md) | Shared controls, status labels, dialogs and evidence viewers. |
| `Layout.tsx`, `AccountMenu.tsx`, `RailResizer.tsx` | Skip link, role navigation, identity, account actions and [preferences](preferences/README.md). Admin and patient rails remember resized widths. Staff use the default expanded width. |
| `index.css`, `Rounds.css` | Shared workspace widths, gutters and headings, global styles, navigation, account panel, sign-in and staff bookmark styles. See [design tokens](styles/README.md). |
| `SavedPatients.tsx`, `savedContext.ts` | Staff bookmarks and the originating patient list, in memory for the signed-in session. |
| [`api/`](api/README.md) | Typed requests, document links and user-facing errors. |
| `format.ts`, `facts.ts`, `evidence.ts` | Dates, names and document types, fact formatting and grouping, and source quote highlighting. |
| `reveal.ts` | Scrolls to what a click opened when it is stacked under its list; leaves the page still beside it. |
| `test-setup.ts`, `test-routes.ts` | Test matchers, cleanup, timeouts and `expectPath` for redirects. Tests live beside the code. `routes.test.tsx` also checks API errors and authentication redirects. |
| `vite-env.d.ts` | Vite client types. |
