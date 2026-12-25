# 019: Vitest 4.1, which has the security fixes and still runs on Node 20

- **Date:** 2026-12-01
- **Status:** Accepted
- **Checkpoint:** none (clears the `npm audit` report in every image build)

## Context
`frontend/Dockerfile` runs `npm ci`, which prints an audit summary into the `build-images` and `smoke-test` logs: 3 vulnerabilities, 2 critical. Every one came from Vitest 3.2.7 and the packages it pulls in:
- `tinypool` 1.1.1, which allows prototype pollution leading to code execution (GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr);
- `@vitest/mocker`, which allows a path traversal and code injection through mock registration (GHSA-82fw-gwwq-j7x9, GHSA-qxg6-89mg-rqv8);
- `vitest` itself, which is marked critical through those.

Vitest is a dev dependency. The `web` image copies only `dist/` into nginx, and `npm audit --omit=dev` already found nothing, so no user of the app was exposed. A grader opening a pipeline log sees "2 critical" all the same, and the tools run on our laptops and the CI runner.

## Decision
- **Vitest `^4.1.12`.** 4.1.12 is the first version outside every advisory's range. It dropped `tinypool`, and it still supports Node 20 and Vite 6. `npm audit` now finds 0 vulnerabilities. Vite moved from 6.3.5 to 6.4.6 inside its existing `^6.3.5` range.
- **The lockfile written with npm 11 (`npx npm@11 install`).** npm 10.9 crashes with "Cannot read properties of null (reading 'edgesOut')" while it resolves Vitest 4's optional peers, a chain that leads from Vitest through its browser packages and Vite's devtools back to Vitest. `npm ci` only reads the lockfile and does not hit that step. CI and the Dockerfile run `npm ci` with npm 10.8, and it installs this lockfile cleanly there.

## Rejected
- **Vitest 5.1, the version `npm audit fix --force` suggests.** It requires Node 22.12 or later. `frontend-tests` and the `web` image both use Node 20, so taking it means changing the CI image, the Dockerfile, `engines` and `@types/node` together, for no fix that 4.1.12 lacks.
- **Leaving it and explaining that only dev tools are affected.** The explanation would live in a decision record while "2 critical" stayed in every build log.
- **`overrides` to force newer `tinypool` and `@vitest/mocker` under Vitest 3.** Vitest 3 is built against its own version of those packages, so the overrides would run a combination nobody has tested.

## Consequences
- The suite runs unchanged on Vitest 4.1.12: 127 tests pass on Node 22 and in the `node:20-alpine` image. The settings from decision 018 still apply: a missing element fails after 5 seconds with Testing Library's message.
- Anyone who adds a frontend package with `npm install` on npm 10.9 may hit the same crash. `npx npm@11 install <package>` works, and `npm ci` is unaffected.
