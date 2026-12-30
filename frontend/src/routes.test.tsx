import { cleanup, render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { routes } from './routes'
import { expectPath } from './test-routes'
import { api, ApiError, setUnauthorizedHandler } from './api/client'

const NURSE = { id: 1, email: 'nokafor@clinic.example', full_name: 'Nkem Okafor', role: 'nurse' }

/** Stubs `fetch`: `/api/auth/me` answers with a signed-in nurse, and every other URL
 * with `answer`. */
function stubFetch(answer: Response | Error) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (url === '/api/auth/me') return Promise.resolve(Response.json(NURSE))
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)
    }),
  )
}

const PATIENT = { id: 6, email: 'syn-00412@patient.example', full_name: 'Daniel Reyes', role: 'patient' }

/** Renders `path` for a signed-in `user`; every other call answers 404. */
function renderAs(user: typeof NURSE | typeof PATIENT, path: string) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/api/auth/me' ? Response.json(user) : Response.json({ detail: 'Not found' }, { status: 404 })))
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

describe('routes', () => {
  it("sends each role to its own first screen", async () => {
    for (const { user, from, to } of [
      { user: PATIENT, from: '/', to: '/portal' },
      { user: PATIENT, from: '/patients', to: '/portal' },
      { user: PATIENT, from: '/admin', to: '/portal' },
      { user: PATIENT, from: '/admin/access', to: '/portal' },
      { user: NURSE, from: '/admin/audit', to: '/patients' },
      { user: NURSE, from: '/portal', to: '/patients' },
      { user: NURSE, from: '/portal/health', to: '/patients' },
    ] as const) {
      await expectPath(renderAs(user, from), to)
      cleanup()
    }
  })
})

describe('api client', () => {
  it('tells the unauthorized handler about a 401, and only a 401', async () => {
    const handler = vi.fn()
    const remove = setUnauthorizedHandler(handler)
    stubFetch(Response.json({ detail: 'Not found' }, { status: 404 }))
    await expect(api.assignedPatients()).rejects.toBeInstanceOf(ApiError)
    expect(handler).not.toHaveBeenCalled()

    stubFetch(Response.json({ detail: 'Sign in to continue.' }, { status: 401 }))
    await expect(api.assignedPatients()).rejects.toEqual(new ApiError(401, 'Sign in to continue.'))
    expect(handler).toHaveBeenCalledOnce()

    remove()
    stubFetch(Response.json({ detail: 'Sign in to continue.' }, { status: 401 }))
    await expect(api.assignedPatients()).rejects.toBeInstanceOf(ApiError)
    expect(handler).toHaveBeenCalledOnce()
  })

  const SERVER_DOWN = 'The CareLoop server is not answering. Try again in a minute.'

  it("still gives a message for unexpected error responses", async () => {
    for (const [, answer, status, message] of [
      // FastAPI's own 422 gives a list of problems, not a sentence.
      ['a list as detail', Response.json({ detail: [{ msg: 'bad' }] }, { status: 422, statusText: 'Unprocessable Content' }), 422, 'CareLoop could not use what was sent. Check the details and try again.'],
      // nginx answers with its own HTML page while the API is down or restarting.
      ['a gateway page that is not JSON', new Response('<html>', { status: 502, statusText: 'Bad Gateway' }), 502, SERVER_DOWN],
      ['a timeout page that is not JSON', new Response('<html>', { status: 504, statusText: 'Gateway Time-out' }), 504, SERVER_DOWN],
      ['no words at all', new Response(null, { status: 500 }), 500, SERVER_DOWN],
      ['no words on another refusal', new Response(null, { status: 409, statusText: 'Conflict' }), 409, 'Conflict'],
    ] as const) {
      stubFetch(answer)
      await expect(api.assignedPatients()).rejects.toEqual(new ApiError(status, message))
    }
  })
})
