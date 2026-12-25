import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { User } from '../api/client'
import { routes } from '../routes'
import { expectPath } from '../test-routes'

const NURSE: User = { id: 1, email: 'nokafor@clinic.example', full_name: 'Nkem Okafor', role: 'nurse' }
const CLINICIAN: User = { id: 2, email: 'pnair@clinic.example', full_name: 'Priya Nair', role: 'clinician' }
const ADMIN: User = { id: 3, email: 'admin@clinic.example', full_name: 'Ada Admin', role: 'admin' }
const PASSWORD = 'correct horse battery'

// Accepted details hold the sign-in page for SUCCESS_PAUSE_MS (1300 ms) while the ticks
// draw, before the next page shows. The shared 10 s wait (test-setup.ts, decision
// ymarwaha/038) covers it; a shorter wait set here would override that for this file and
// fail on a busy CI runner, as a 3 s one did.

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
  it('sends a signed-out visitor to the sign-in screen', async () => {
    fakeServer(null)
    const router = renderAt('/')

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    await expectPath(router, '/sign-in')
    expect(screen.queryByRole('button', { name: 'Log out' })).not.toBeInTheDocument()
  })

  it('posts the email and password as JSON', async () => {
    const fetchMock = fakeServer(null)
    renderAt('/sign-in')

    await signIn('PNair@Clinic.Example')

    expect(fetchMock).toHaveBeenCalledWith('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'PNair@Clinic.Example', password: PASSWORD }),
    })
  })

  it('takes a clinician to the patient list', async () => {
    fakeServer(null)
    const router = renderAt('/')

    await signIn(CLINICIAN.email)

    expect(await screen.findByText('Priya Nair')).toBeInTheDocument()
    await expectPath(router, '/patients')
  })

  it('takes an admin to the admin screen', async () => {
    fakeServer(null)
    const router = renderAt('/')

    await signIn(ADMIN.email)

    expect(await screen.findByText('Ada Admin')).toBeInTheDocument()
    await expectPath(router, '/admin')
  })

  it('returns to the page the visitor first asked for', async () => {
    fakeServer(null)
    const router = renderAt('/admin')
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()

    await signIn(ADMIN.email)

    expect(await screen.findByText('Ada Admin')).toBeInTheDocument()
    await expectPath(router, '/admin')
  })

  it('says the details do not match, inline, and stays on sign-in', async () => {
    fakeServer(null)
    const router = renderAt('/sign-in')

    await signIn(NURSE.email, 'wrong password')

    const message = await screen.findByRole('alert')
    expect(message).toHaveTextContent("That email and password don't match. Try again.")
    // Both fields are marked invalid and point at the one message (decision ymarwaha/029).
    for (const field of [screen.getByLabelText(/Email/), screen.getByLabelText(/Password/)]) {
      expect(field).toHaveAttribute('aria-invalid', 'true')
      expect(field).toHaveAccessibleDescription("That email and password don't match. Try again.")
    }
    expect(document.querySelectorAll('.sign-in__control--error')).toHaveLength(2)
    expect(document.querySelector('.notice')).toBeNull()
    await expectPath(router, '/sign-in')
  })

  it('clears the refused password but keeps the email to try again', async () => {
    fakeServer(null)
    renderAt('/sign-in')

    await signIn(NURSE.email, 'wrong password')

    await screen.findByRole('alert')
    expect(screen.getByLabelText(/Password/)).toHaveValue('')
    expect(screen.getByLabelText(/Password/)).toHaveFocus()
    expect(screen.getByLabelText(/Email/)).toHaveValue(NURSE.email)
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  it('clears the error as soon as the user types again', async () => {
    fakeServer(null)
    renderAt('/sign-in')

    await signIn(NURSE.email, 'wrong password')
    await screen.findByRole('alert')

    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'c' } })

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(document.querySelector('.sign-in__control--error')).toBeNull()
    expect(screen.getByLabelText(/Email/)).not.toHaveAttribute('aria-invalid')
    expect(screen.getByLabelText(/Password/)).not.toHaveAttribute('aria-invalid')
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
    expect(screen.getByLabelText(/Password/)).toHaveValue('')
  })

  it('stops an email longer than the server accepts', async () => {
    fakeServer(null)
    renderAt('/sign-in')

    expect(await screen.findByLabelText(/Email/)).toHaveAttribute('maxLength', '254')
  })

  it('asks only for a labelled email and password, under the CareLoop name', async () => {
    fakeServer(null)
    renderAt('/sign-in')

    // Each field keeps a real label as its name, not just its placeholder (decision ymarwaha/029).
    const email = await screen.findByLabelText(/Email/)
    expect(email).toHaveAccessibleName('Email (required)')
    expect(email).toHaveAttribute('autocomplete', 'username')
    expect(email).toBeRequired()
    const password = screen.getByLabelText(/Password/)
    expect(password).toHaveAccessibleName('Password (required)')
    expect(password).toHaveAttribute('autocomplete', 'current-password')
    expect(password).toBeRequired()
    // The card greets: "Welcome back", then one line saying what this is. The only
    // CareLoop link stays in the top bar; the card's mark is decorative.
    const card = screen.getByRole('heading', { level: 1, name: 'Welcome back' }).closest('.card')
    expect(card).not.toBeNull()
    expect(within(card as HTMLElement).getByText('Sign in to CareLoop')).toBeInTheDocument()
    expect(within(card as HTMLElement).queryByRole('link')).not.toBeInTheDocument()
    expect((card as HTMLElement).querySelector('svg.brand-mark')).toHaveAttribute('aria-hidden', 'true')
    expect(within(card as HTMLElement).getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(document.title).toBe('Sign in – CareLoop')

    expect(screen.queryByText(/Access is limited to patients assigned to you/)).not.toBeInTheDocument()
    expect(screen.queryByText(/All actions are recorded/)).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByText(/remember me/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/forgot/i)).not.toBeInTheDocument()
    expect(screen.getAllByRole('textbox')).toHaveLength(1) // the password field has no textbox role
  })

  it('reads "Signing in…" while it waits', async () => {
    let answer: (response: Response) => void = () => {}
    fakeServer(null, {
      '/api/auth/login': () => new Promise<Response>((resolve) => (answer = resolve)),
    })
    renderAt('/sign-in')

    await signIn(NURSE.email)

    expect(await screen.findByRole('button', { name: 'Signing in…' })).toBeDisabled()
    answer(Response.json({ detail: 'Email or password is incorrect.' }, { status: 401 }))
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  it('ticks both fields and says "Signed in" before it leaves', async () => {
    fakeServer(null)
    const router = renderAt('/sign-in')

    await signIn(NURSE.email)

    // The status region is on the page from the start, empty, so a screen reader hears
    // the change; wait for its words, not for the region itself.
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Signed in'))
    expect(screen.getByRole('button', { name: 'Signed in' })).toBeDisabled()
    expect(document.querySelectorAll('.sign-in__control--done')).toHaveLength(2)
    expect(document.querySelectorAll('svg.sign-in__tick')).toHaveLength(2)
    expect(await screen.findByText('Nkem Okafor')).toBeInTheDocument()
    await expectPath(router, '/patients')
  })

  it('shows no tick when the details are refused', async () => {
    fakeServer(null)
    renderAt('/sign-in')

    await signIn(NURSE.email, 'wrong password')

    await screen.findByRole('alert')
    expect(screen.getByRole('status')).toHaveTextContent('')
    expect(document.querySelector('.sign-in__control--done')).toBeNull()
  })

  it('sends a signed-in user away from the sign-in screen', async () => {
    fakeServer(NURSE)
    const router = renderAt('/sign-in')

    expect(await screen.findByText('Nkem Okafor')).toBeInTheDocument()
    await expectPath(router, '/patients')
  })
})

describe('the session', () => {
  it('is restored on reload, and the header names the user and role', async () => {
    fakeServer(CLINICIAN)
    renderAt('/patients')

    const header = await screen.findByRole('banner')
    expect(await within(header).findByText('Priya Nair')).toBeInTheDocument()
    expect(within(header).getByText('Clinician')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Welcome back' })).not.toBeInTheDocument()
  })

  it('ends with Log out, in the account panel, which returns to sign-in', async () => {
    const fetchMock = fakeServer(NURSE)
    const router = renderAt('/patients')

    fireEvent.click(await screen.findByRole('button', { name: `${NURSE.full_name}, Nurse` }))
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }))

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' })
    await expectPath(router, '/sign-in')
  })

  it('returns to sign-in when any request answers 401', async () => {
    // The admin deactivated this nurse after the page loaded.
    fakeServer(NURSE, {
      '/api/patients': () => Response.json({ detail: 'Sign in to continue.' }, { status: 401 }),
    })
    renderAt('/patients')

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
  })

  it('says so plainly when the server cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))))
    renderAt('/patients')

    expect(await screen.findByRole('alert')).toHaveTextContent(/cannot reach the server/)
  })
})

describe('route guards', () => {
  it("sends a nurse from the admin screen to the nurse's own first screen", async () => {
    fakeServer(NURSE)
    const router = renderAt('/admin')

    expect(await screen.findByText('Nkem Okafor')).toBeInTheDocument()
    await expectPath(router, '/patients')
    expect(screen.queryByRole('heading', { name: 'Users and access' })).not.toBeInTheDocument()
  })

  it('sends an admin from the patient list to the admin screen', async () => {
    fakeServer(ADMIN)
    const router = renderAt('/patients')

    expect(await screen.findByRole('heading', { name: 'Users and access' })).toBeInTheDocument()
    await expectPath(router, '/admin')
  })
})
