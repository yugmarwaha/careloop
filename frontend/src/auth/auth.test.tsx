import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { User } from '../api/client'
import { routes } from '../routes'
import { expectPath } from '../test-routes'

const NURSE: User = { id: 1, email: 'nokafor@clinic.example', full_name: 'Nkem Okafor', role: 'nurse' }
const CLINICIAN: User = { id: 2, email: 'pnair@clinic.example', full_name: 'Priya Nair', role: 'clinician' }
const ADMIN: User = { id: 3, email: 'admin@clinic.example', full_name: 'Ada Admin', role: 'admin' }
const PASSWORD = 'correct horse battery'

/** A fake backend that remembers who is signed in, as the real one does with its
 * cookie. `overrides` answers other paths, such as one that ends the session, or one
 * that has not answered yet. */
function fakeServer(
  signedIn: User | null,
  overrides: Record<string, () => Response | Promise<Response>> = {},
) {
  let current = signedIn
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url in overrides) return overrides[url]()
    switch (url) {
      case '/api/auth/me':
        return current
          ? Response.json(current)
          : Response.json({ detail: 'Sign in to continue.' }, { status: 401 })
      case '/api/auth/login': {
        const { email, password } = JSON.parse(String(init?.body)) as Record<string, string>
        const user = [NURSE, CLINICIAN, ADMIN].find((u) => u.email === email.toLowerCase())
        if (user && password === PASSWORD) {
          current = user
          return Response.json(user)
        }
        return Response.json({ detail: 'Email or password is incorrect.' }, { status: 401 })
      }
      case '/api/auth/logout':
        current = null
        return new Response(null, { status: 204 })
      case '/api/patients': // the patient list, a nurse's or clinician's first screen
        return Response.json([])
      default:
        return Response.json({ detail: 'Not Found' }, { status: 404 })
    }
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

async function signIn(email: string, password = PASSWORD) {
  fireEvent.change(await screen.findByLabelText(/Email/), { target: { value: email } })
  fireEvent.change(screen.getByLabelText(/Password/), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

describe('sign-in', () => {
  it.each(['/sign-in', '/sign-in/'])('omits the app header on %s', async (path) => {
    fakeServer(null)
    renderAt(path)
    expect(await screen.findByRole('heading', { name: 'Sign in to CareLoop' })).toBeInTheDocument()
    expect(screen.queryByRole('banner')).not.toBeInTheDocument()
  })

  it('reveals the password on request and masks it again after a refusal', async () => {
    fakeServer(null)
    renderAt('/sign-in')
    const password = await screen.findByLabelText('Password')
    expect(password).toHaveAttribute('type', 'password')
    fireEvent.change(password, { target: { value: 'typo' } })
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(password).toHaveAttribute('type', 'text')
    expect(password).toHaveValue('typo')
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(password).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }))
    await signIn(NURSE.email, 'typo')
    expect(await screen.findByRole('alert')).toHaveTextContent(/don't match/)
    expect(screen.queryByText('Signed in')).not.toBeInTheDocument()
    const email = screen.getByLabelText('Email')
    expect(email).toHaveAttribute('aria-invalid', 'true')
    expect(password).toHaveAttribute('aria-invalid', 'true')
    expect(password).toHaveAttribute('type', 'password')
    expect(password).toHaveValue('')
    expect(password).toHaveFocus()

    fireEvent.change(password, { target: { value: PASSWORD } })
    expect(email).toBeValid()
    expect(password).toBeValid()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows a dismissible confirmation after signing in', async () => {
    fakeServer(null)
    const router = renderAt('/sign-in')

    await signIn(NURSE.email)

    await expectPath(router, '/patients')
    expect(await screen.findByText('Signed in')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
    await waitFor(() => expect(screen.queryByText('Signed in')).not.toBeInTheDocument())
  })

  it('confirms sign-in on the page the visitor first asked for', async () => {
    fakeServer(null)
    const router = renderAt('/admin')
    expect(await screen.findByRole('heading', { name: 'Sign in to CareLoop' })).toBeInTheDocument()

    await signIn(ADMIN.email)

    expect(await screen.findByText('Ada Admin')).toBeInTheDocument()
    await expectPath(router, '/admin')
    expect(await screen.findByText('Signed in')).toBeInTheDocument()
  })

  it('says the server is not answering when the API is down behind nginx', async () => {
    fakeServer(null, {
      '/api/auth/login': () => new Response('<html>502</html>', { status: 502, statusText: 'Bad Gateway' }),
    })
    renderAt('/sign-in')

    await signIn(NURSE.email)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The CareLoop server is not answering. Try again in a minute.',
    )
    expect(screen.queryByText('Signed in')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Email')).not.toHaveAttribute('aria-invalid', 'true')
    const password = screen.getByLabelText('Password')
    expect(password).toHaveValue('')
    expect(password).not.toHaveAttribute('aria-invalid', 'true')
  })
})

describe('the session', () => {
  it('ends with Log out, in the account panel, which returns to sign-in', async () => {
    const fetchMock = fakeServer(NURSE)
    const router = renderAt('/patients')

    const account = await screen.findByRole('button', { name: `${NURSE.full_name}, Nurse` })
    expect(screen.queryByText('Signed in')).not.toBeInTheDocument()
    fireEvent.click(account)
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }))

    expect(await screen.findByRole('heading', { name: 'Sign in to CareLoop' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' })
    await expectPath(router, '/sign-in')
  })

  it('says so plainly when the server cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    renderAt('/patients')

    expect(await screen.findByRole('alert')).toHaveTextContent(/cannot reach the server/)
  })
})
