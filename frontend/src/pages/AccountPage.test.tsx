import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '../routes'

const NURSE = { id: 1, email: 'nokafor@clinic.example', full_name: 'Nkem Okafor', role: 'nurse' }

/** A fake backend: `/auth/me` answers `user`, and `/auth/password` answers `password`. */
function openAccount(user: object, password: () => Response | Promise<Response> = () => new Response(null, { status: 204 })) {
  const sent: { url: string; body: unknown }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    sent.push({ url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null })
    if (url === '/api/auth/me') return Response.json(user)
    if (url === '/api/auth/password') return password()
    return Response.json({ detail: 'Not found' }, { status: 404 })
  }))
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/account'] })} />)
  return sent
}

function fill(current: string, next: string, again: string) {
  fireEvent.change(screen.getByLabelText(/^Current password/), { target: { value: current } })
  fireEvent.change(screen.getByLabelText(/^New password \(/), { target: { value: next } })
  fireEvent.change(screen.getByLabelText(/^Confirm new password/), { target: { value: again } })
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
}

const passwordCalls = (sent: { url: string; body: unknown }[]) => sent.filter((r) => r.url === '/api/auth/password')

describe('the Account page', () => {
  it('checks the two new passwords match, and are long enough, before sending', async () => {
    const sent = openAccount(NURSE)
    await screen.findByRole('heading', { name: 'Change password' })

    fill('old password here', 'a longer new password', 'a different one!!')
    expect(await screen.findByText('The two new passwords do not match.')).toBeInTheDocument()
    expect(screen.getByLabelText(/^Confirm new password/)).toHaveFocus()

    fill('old password here', 'short', 'short')
    expect(await screen.findByText('Use at least 12 characters.')).toBeInTheDocument()
    expect(passwordCalls(sent)).toEqual([])
  })

  it('shows a wrong current password on its own field', async () => {
    openAccount(NURSE, () => Response.json({ detail: 'Your current password is not right.' }, { status: 422 }))
    await screen.findByRole('heading', { name: 'Change password' })

    fill('wrong password', 'a longer new password', 'a longer new password')

    const current = screen.getByLabelText(/^Current password/)
    await waitFor(() => expect(current).toHaveAttribute('aria-invalid', 'true'))
    expect(current).toHaveFocus()
    const field = current.closest('.field') as HTMLElement
    expect(within(field).getByText('Your current password is not right.')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('')
  })

  it('keeps a server refusal beside the new password and lets the user retry', async () => {
    const reason = 'Your new password is the same as your current one.'
    const password = vi.fn()
      .mockReturnValueOnce(Response.json({ detail: reason }, { status: 422 }))
      .mockReturnValueOnce(new Response(null, { status: 204 }))
    openAccount(NURSE, password)
    await screen.findByRole('heading', { name: 'Change password' })
    fill('old password here', 'old password here', 'old password here')
    await screen.findByText(reason)
    const next = screen.getByLabelText(/^New password/)
    expect(next).toHaveFocus()
    expect(next).toHaveAccessibleDescription(reason)
    fireEvent.click(screen.getByRole('button', { name: 'Show new password' }))
    fill('old password here', 'a longer new password', 'a longer new password')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Your password is changed.'))
    expect(next).toHaveAttribute('type', 'password')
    expect(screen.queryByText(reason)).toBeNull()
  })

  it('reveals only the selected field and keeps password manager hints', async () => {
    openAccount(NURSE)
    const current = await screen.findByLabelText(/^Current password/)
    const next = screen.getByLabelText(/^New password/)
    const again = screen.getByLabelText(/^Confirm new password/)
    expect(current).toHaveAttribute('autocomplete', 'current-password')
    for (const input of [next, again]) expect(input).toHaveAttribute('autocomplete', 'new-password')
    expect(next).toHaveAccessibleDescription('At least 12 characters.')
    expect(screen.getByText('This signs you out of other browsers.')).toBeVisible()
    for (const [label, input] of [
      ['current password', current], ['new password', next], ['confirm new password', again],
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name: 'Show ' + label }))
      for (const control of [current, next, again]) {
        expect(control).toHaveAttribute('type', input === control ? 'text' : 'password')
      }
    }
    fireEvent.click(screen.getByRole('button', { name: 'Hide confirm new password' }))
    expect(again).toHaveAttribute('type', 'password')
  })

  it('submits autofilled values once, clears and masks fields, and announces success', async () => {
    let finish!: (value: Response) => void
    const pending = new Promise<Response>((resolve) => { finish = resolve })
    const sent = openAccount(NURSE, () => pending)
    const current = await screen.findByLabelText<HTMLInputElement>(/^Current password/)
    const next = screen.getByLabelText<HTMLInputElement>(/^New password \(/)
    const again = screen.getByLabelText<HTMLInputElement>(/^Confirm new password/)
    // Autofill can populate controls without dispatching React change events.
    current.value = 'old password here'
    next.value = again.value = 'a longer new password'
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
    expect(screen.getByRole('button', { name: 'Changing…' })).toBeDisabled()
    fireEvent.submit(current.form!)
    expect(passwordCalls(sent)).toEqual([{
      url: '/api/auth/password',
      body: { current_password: current.value, new_password: next.value },
    }])
    finish(new Response(null, { status: 204 }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Your password is changed.'))
    for (const input of [current, next, again]) {
      expect(input).toHaveValue('')
      expect(input).toHaveAttribute('type', 'password')
    }
    expect(screen.getByRole('heading', { name: 'Change password' })).toHaveFocus()
  })

  it('retains the form after an outage and accepts a retry', async () => {
    let offline = true
    const sent = openAccount(NURSE, () => offline ? new Response(null, { status: 503 }) : new Response(null, { status: 204 }))
    await screen.findByRole('heading', { name: 'Change password' })
    fill('old password here', 'a longer new password', 'a longer new password')
    expect(await screen.findByRole('alert')).toHaveTextContent(/not answering/)
    expect(screen.getByRole('button', { name: 'Change password' })).toHaveFocus()
    offline = false
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Your password is changed.'))
    expect(passwordCalls(sent)).toHaveLength(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps a long identity intact and focuses the first invalid field in Spanish', async () => {
    localStorage.setItem('careloop.language', 'es')
    try {
      const user = {
        ...NURSE, full_name: 'Aleksandra Wiśniewska-Kowalczyk',
        email: 'aleksandra.wisniewska@northwind-industries-holdings.example.com',
      }
      const sent = openAccount(user)
      await screen.findByRole('heading', { name: 'Cambiar contraseña' })
      expect(screen.getByRole('heading', { name: user.full_name })).toBeVisible()
      expect(within(screen.getByRole('main')).getByText(user.email)).toBeVisible()
      fireEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }))
      const current = screen.getByLabelText(/^Contraseña actual/)
      expect(current).toHaveFocus()
      expect(current).toHaveAccessibleDescription('Escribe tu contraseña actual.')
      expect(passwordCalls(sent)).toHaveLength(0)
    } finally {
      localStorage.removeItem('careloop.language')
    }
  })
})
