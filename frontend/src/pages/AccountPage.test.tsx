import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '../routes'

const NURSE = { id: 1, email: 'nokafor@clinic.example', full_name: 'Nkem Okafor', role: 'nurse' }

/** A fake backend: `/auth/me` answers `user`, and `/auth/password` answers `password`. */
function openAccount(user: object, password: () => Response = () => new Response(null, { status: 204 })) {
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
  fireEvent.change(screen.getByLabelText(/^New password again/), { target: { value: again } })
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }))
}

const passwordCalls = (sent: { url: string; body: unknown }[]) => sent.filter((r) => r.url === '/api/auth/password')

describe('the Account page', () => {
  it('checks the two new passwords match, and are long enough, before sending', async () => {
    const sent = openAccount(NURSE)
    await screen.findByRole('heading', { name: 'Change password' })

    fill('old password here', 'a longer new password', 'a different one!!')
    expect(await screen.findByText('The two new passwords do not match.')).toBeInTheDocument()
    expect(screen.getByLabelText(/^New password again/)).toHaveFocus()

    fill('old password here', 'short', 'short')
    expect(await screen.findByText('Your new password needs at least 12 characters.')).toBeInTheDocument()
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
})
