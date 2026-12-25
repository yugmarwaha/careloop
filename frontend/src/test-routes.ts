import { waitFor } from '@testing-library/react'
import type { createMemoryRouter } from 'react-router'
import { expect } from 'vitest'

/** Waits until `router` is at `path`, and fails if it never gets there.
 *
 * A screen's text can appear before a `<Navigate>` redirect has finished, so a bare
 * check of `router.state.location.pathname` right after `findBy...` races the redirect
 * and fails now and then in CI (pipeline 1848810). Route tests check the URL only
 * through this. */
export async function expectPath(router: ReturnType<typeof createMemoryRouter>, path: string) {
  await waitFor(() => expect(router.state.location.pathname).toBe(path))
}
