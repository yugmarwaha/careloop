# auth

Who is signed in, and which screens they may open. The backend decides access on every request (`backend/app/auth.py`); this folder only keeps the screens in step with it.

| File | What it is |
|---|---|
| `context.ts` | `useAuth()`, which gives the `session` (checking, signed out, signed in with the user, or server unreachable) with `logIn` and `logOut`; and `homeFor(role)`, each role's first screen (`/portal` for a patient). Each role's name is in `../preferences/messages.ts`, under `roles`. |
| `AuthProvider.tsx` | Holds the session for every screen. It asks `/auth/me` on load, so a reload keeps the session the cookie still carries, and it signs the app out on any 401 from any call, such as after an admin deactivates the user. The session cookie is HttpOnly, so this code never sees the token. |
| `RequireRole.tsx` | `RequireRole`, the route guard: signed out goes to `/sign-in` and remembers the page asked for; a role that cannot use the screen goes to its own first screen. `HomeRedirect` sends `/` to that first screen. |
| `auth.test.tsx` | Sign-in, the session and the guards against a fake backend that keeps the session: landing by role, returning to the page asked for, the server's message for wrong details, with the password cleared and the email kept, restoring on reload, **Log out**, a 401 from any call, an unreachable server, and each role kept to its screens. |

The auth context sits in `../routes.tsx` around `Layout`, so every screen and every test that renders the routes has it.
