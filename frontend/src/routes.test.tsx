import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { routes } from './routes'
import { expectPath } from './test-routes'
import { api, ApiError, setUnauthorizedHandler } from './api/client'

function renderAt(path: string) {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />)
}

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
  it.each([
    { user: PATIENT, from: '/', to: '/portal' },
    { user: PATIENT, from: '/patients', to: '/portal' },
    { user: PATIENT, from: '/admin', to: '/portal' },
    { user: NURSE, from: '/portal', to: '/patients' },
    { user: NURSE, from: '/portal/health', to: '/patients' },
  ])('sends a $user.role from $from to their own first screen, $to', async ({ user, from, to }) => {
    await expectPath(renderAs(user, from), to)
  })

  it("gives a patient the portal's rail, and no staff link", async () => {
    renderAs(PATIENT, '/portal')
    const rail = await screen.findByRole('navigation', { name: 'Main' })
    expect(rail).toHaveTextContent('Home')
    expect(rail).toHaveTextContent('My health')
    expect(rail).not.toHaveTextContent('Patients')
    expect(screen.getByText('Patient')).toBeInTheDocument() // the role in the top bar
  })

  it('shows a not-found page for an unknown path', () => {
    stubFetch(Response.json({ status: 'ok' }))
    renderAt('/nowhere')
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })
})

describe('api client', () => {
  it("keeps the backend's own words on a server error", async () => {
    stubFetch(Response.json({ detail: 'The database is not answering.' }, { status: 503 }))
    await expect(api.health()).rejects.toEqual(new ApiError(503, 'The database is not answering.'))
  })

  it('raises ApiError with FastAPI detail on an error status', async () => {
    stubFetch(Response.json({ detail: 'Patient not found' }, { status: 404 }))
    await expect(api.health()).rejects.toEqual(new ApiError(404, 'Patient not found'))
  })

  it('tells the unauthorized handler about a 401, and only a 401', async () => {
    const handler = vi.fn()
    const remove = setUnauthorizedHandler(handler)
    stubFetch(Response.json({ detail: 'Not found' }, { status: 404 }))
    await expect(api.health()).rejects.toBeInstanceOf(ApiError)
    expect(handler).not.toHaveBeenCalled()

    stubFetch(Response.json({ detail: 'Sign in to continue.' }, { status: 401 }))
    await expect(api.health()).rejects.toEqual(new ApiError(401, 'Sign in to continue.'))
    expect(handler).toHaveBeenCalledOnce()

    remove()
    stubFetch(Response.json({ detail: 'Sign in to continue.' }, { status: 401 }))
    await expect(api.health()).rejects.toBeInstanceOf(ApiError)
    expect(handler).toHaveBeenCalledOnce()
  })

  it('gives a plain message when the server cannot be reached', async () => {
    stubFetch(new TypeError('Failed to fetch'))
    await expect(api.health()).rejects.toEqual(
      new ApiError(0, 'CareLoop cannot reach the server. Check your connection.'),
    )
  })

  const SERVER_DOWN = 'The CareLoop server is not answering. Try again in a minute.'

  it.each([
    // FastAPI's own 422 gives a list of problems, not a sentence.
    ['a list as detail', Response.json({ detail: [{ msg: 'bad' }] }, { status: 422, statusText: 'Unprocessable Content' }), 422, 'CareLoop could not use what was sent. Check the details and try again.'],
    // nginx answers with its own HTML page while the API is down or restarting.
    ['a gateway page that is not JSON', new Response('<html>', { status: 502, statusText: 'Bad Gateway' }), 502, SERVER_DOWN],
    ['a timeout page that is not JSON', new Response('<html>', { status: 504, statusText: 'Gateway Time-out' }), 504, SERVER_DOWN],
    ['no words at all', new Response(null, { status: 500 }), 500, SERVER_DOWN],
    ['no words on another refusal', new Response(null, { status: 409, statusText: 'Conflict' }), 409, 'Conflict'],
  ])('still gives a message for an error with %s', async (_, answer, status, message) => {
    stubFetch(answer)
    await expect(api.health()).rejects.toEqual(new ApiError(status, message))
  })

  it('keeps a newer unauthorized handler when an older one is removed', async () => {
    const older = vi.fn()
    const newer = vi.fn()
    const removeOlder = setUnauthorizedHandler(older)
    const removeNewer = setUnauthorizedHandler(newer)
    removeOlder()
    stubFetch(Response.json({ detail: 'Sign in' }, { status: 401 }))
    await expect(api.health()).rejects.toBeInstanceOf(ApiError)
    expect(newer).toHaveBeenCalledOnce()
    expect(older).not.toHaveBeenCalled()
    removeNewer()
  })

  it('returns nothing for a 204 answer', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(null, { status: 204 }))))
    await expect(api.logOut()).resolves.toBeUndefined()
  })
})
